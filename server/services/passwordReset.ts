import bcrypt from "bcryptjs";
import { UserModel } from "../models/User.js";
import { PasswordResetChallengeModel } from "../models/PasswordResetChallenge.js";
import {
  createSixDigitOtp,
  createSingleUseProof,
  hashPhoneIdentifier,
  hashOtpValue,
  hashesMatch,
  isValidOtpPhone,
  MAX_PHONE_OTP_REQUESTS_PER_WINDOW,
  MAX_SMS_OTP_ATTEMPTS,
  OTP_PROOF_LIFETIME_MS,
  OTP_PHONE_REQUEST_WINDOW_MS,
  SMS_OTP_LIFETIME_MS,
  SMS_OTP_RESEND_COOLDOWN_MS,
} from "./otpSecurity.js";
import {
  getUniSmsConfig,
  sendUniSms,
  UniSmsError,
  type UniSmsConfig,
} from "./uniSms.js";

export class PasswordResetError extends Error {
  constructor(
    message: string,
    readonly statusCode: number
  ) {
    super(message);
    this.name = "PasswordResetError";
  }
}

function getPasswordResetSmsConfig(): UniSmsConfig {
  try {
    return getUniSmsConfig();
  } catch (error) {
    if (error instanceof UniSmsError) {
      throw new PasswordResetError(
        "Password reset is temporarily unavailable.",
        503
      );
    }
    throw error;
  }
}

function isDuplicateKeyError(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === 11000
  );
}

export async function requestPasswordResetOtp(phone: string) {
  if (!isValidOtpPhone(phone)) {
    throw new PasswordResetError(
      "Phone number must start with 09 and contain 11 digits.",
      400
    );
  }

  const config = getPasswordResetSmsConfig();
  const user = await UserModel.findOne({ phone }).select("_id");
  if (!user) return;

  const phoneKey = hashPhoneIdentifier("password-reset-challenge", phone);
  const now = new Date();
  const requestWindowCutoff = new Date(
    now.getTime() - OTP_PHONE_REQUEST_WINDOW_MS
  );
  await PasswordResetChallengeModel.updateOne(
    { phoneKey, requestWindowStartedAt: { $lte: requestWindowCutoff } },
    {
      $set: {
        requestCount: 0,
        requestWindowStartedAt: now,
      },
    }
  );

  const code = createSixDigitOtp();
  const otpExpiresAt = new Date(now.getTime() + SMS_OTP_LIFETIME_MS);
  const cooldownUntil = new Date(now.getTime() + SMS_OTP_RESEND_COOLDOWN_MS);
  const otpHash = hashOtpValue("password-reset-otp", phone, code);

  let challenge;
  try {
    challenge = await PasswordResetChallengeModel.findOneAndUpdate(
      {
        phoneKey,
        requestCount: { $lt: MAX_PHONE_OTP_REQUESTS_PER_WINDOW },
        $and: [
          {
            $or: [
              { resendAvailableAt: { $lte: now } },
              { resendAvailableAt: { $exists: false } },
            ],
          },
          {
            $or: [
              { requestWindowStartedAt: { $gt: requestWindowCutoff } },
              { requestWindowStartedAt: { $exists: false } },
            ],
          },
        ],
      },
      {
        $set: {
          otpHash,
          otpExpiresAt,
          attempts: 0,
          resendAvailableAt: cooldownUntil,
          expiresAt: new Date(now.getTime() + OTP_PHONE_REQUEST_WINDOW_MS),
        },
        $inc: { requestCount: 1 },
        $unset: {
          resetProofHash: 1,
          resetProofExpiresAt: 1,
        },
        $setOnInsert: {
          phoneKey,
          requestWindowStartedAt: now,
        },
      },
      {
        returnDocument: "after",
        upsert: true,
        setDefaultsOnInsert: true,
      }
    );
  } catch (error) {
    if (isDuplicateKeyError(error)) return;
    throw error;
  }

  if (!challenge) return;

  // Avoid making request latency reveal whether an account exists.
  void sendUniSms(
    config,
    phone,
    `Your Havestra password reset code is ${code}. It expires in 10 minutes.`
  ).catch(async error => {
    console.error("[PasswordReset] SMS delivery failed", {
      errorName: error instanceof Error ? error.name : "Error",
    });
    try {
      await PasswordResetChallengeModel.updateOne(
        { phoneKey, otpHash },
        { $unset: { otpHash: 1, otpExpiresAt: 1 } }
      );
    } catch (cleanupError) {
      console.error("[PasswordReset] Failed to clear undelivered challenge", {
        errorName:
          cleanupError instanceof Error ? cleanupError.name : "Error",
      });
    }
  });
}

export async function verifyPasswordResetOtp(phone: string, code: string) {
  if (!isValidOtpPhone(phone) || !/^\d{6}$/.test(code)) {
    throw new PasswordResetError(
      "The verification code is invalid or expired.",
      400
    );
  }

  const now = new Date();
  const phoneKey = hashPhoneIdentifier("password-reset-challenge", phone);
  const challenge = await PasswordResetChallengeModel.findOneAndUpdate(
    {
      phoneKey,
      otpExpiresAt: { $gt: now },
      attempts: { $lt: MAX_SMS_OTP_ATTEMPTS },
    },
    { $inc: { attempts: 1 } },
    { returnDocument: "after" }
  ).select("+otpHash");

  if (
    !challenge?.otpHash ||
    !hashesMatch(
      challenge.otpHash,
      hashOtpValue("password-reset-otp", phone, code)
    )
  ) {
    throw new PasswordResetError(
      "The verification code is invalid or expired.",
      400
    );
  }

  const resetProof = createSingleUseProof();
  const proofExpiresAt = new Date(Date.now() + OTP_PROOF_LIFETIME_MS);
  const proofHash = hashOtpValue("password-reset-proof", phone, resetProof);
  const updatedChallenge = await PasswordResetChallengeModel.findOneAndUpdate(
    {
      _id: challenge._id,
      otpHash: challenge.otpHash,
      otpExpiresAt: { $gt: new Date() },
      attempts: { $lte: MAX_SMS_OTP_ATTEMPTS },
    },
    {
      $set: {
        resetProofHash: proofHash,
        resetProofExpiresAt: proofExpiresAt,
        expiresAt: new Date(Date.now() + OTP_PHONE_REQUEST_WINDOW_MS),
      },
      $unset: { otpHash: 1, otpExpiresAt: 1 },
    },
    { returnDocument: "after" }
  );

  if (!updatedChallenge) {
    throw new PasswordResetError(
      "The verification code is invalid or expired.",
      400
    );
  }

  return resetProof;
}

export async function completePasswordReset(
  phone: string,
  resetProof: string,
  newPassword: string
) {
  if (!isValidOtpPhone(phone) || !resetProof || resetProof.length > 256) {
    throw new PasswordResetError(
      "The password reset proof is invalid or expired.",
      400
    );
  }
  if (typeof newPassword !== "string" || newPassword.length < 6) {
    throw new PasswordResetError(
      "Password must be at least 6 characters.",
      400
    );
  }

  const challenge = await PasswordResetChallengeModel.findOneAndDelete({
    phoneKey: hashPhoneIdentifier("password-reset-challenge", phone),
    resetProofHash: hashOtpValue("password-reset-proof", phone, resetProof),
    resetProofExpiresAt: { $gt: new Date() },
  });
  if (!challenge) {
    throw new PasswordResetError(
      "The password reset proof is invalid or expired.",
      400
    );
  }

  const passwordHash = await bcrypt.hash(newPassword, 10);
  const result = await UserModel.updateOne(
    { phone },
    { $set: { password: passwordHash } }
  );
  if (result.matchedCount !== 1) {
    throw new PasswordResetError("Unable to reset the password.", 500);
  }
}
