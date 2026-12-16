import { UserModel } from "../models/User.js";
import { RegistrationOtpChallengeModel } from "../models/RegistrationOtpChallenge.js";
import {
  createSixDigitOtp,
  createSingleUseProof,
  hashOtpValue,
  hashesMatch,
  isValidOtpPhone,
  MAX_SMS_OTP_ATTEMPTS,
  OTP_PROOF_LIFETIME_MS,
  SMS_OTP_LIFETIME_MS,
  SMS_OTP_RESEND_COOLDOWN_MS,
} from "./otpSecurity.js";
import {
  getUniSmsConfig,
  sendUniSms,
  UniSmsError,
} from "./uniSms.js";

export class RegistrationOtpError extends Error {
  constructor(
    message: string,
    readonly statusCode: number
  ) {
    super(message);
    this.name = "RegistrationOtpError";
  }
}

function getRegistrationSmsConfig() {
  try {
    return getUniSmsConfig();
  } catch (error) {
    if (error instanceof UniSmsError) {
      throw new RegistrationOtpError(error.message, 503);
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

export async function requestRegistrationOtp(phone: string) {
  if (!isValidOtpPhone(phone)) {
    throw new RegistrationOtpError(
      "Phone number must start with 09 and contain 11 digits.",
      400
    );
  }

  const config = getRegistrationSmsConfig();
  const existingUser = await UserModel.findOne({ phone }).select("_id");
  if (existingUser) return;

  const now = new Date();
  const code = createSixDigitOtp();
  const otpExpiresAt = new Date(now.getTime() + SMS_OTP_LIFETIME_MS);
  const cooldownUntil = new Date(now.getTime() + SMS_OTP_RESEND_COOLDOWN_MS);
  const otpHash = hashOtpValue("registration-otp", phone, code);

  let challenge;
  try {
    challenge = await RegistrationOtpChallengeModel.findOneAndUpdate(
      {
        phone,
        $or: [
          { resendAvailableAt: { $lte: now } },
          { resendAvailableAt: { $exists: false } },
        ],
      },
      {
        $set: {
          otpHash,
          otpExpiresAt,
          attempts: 0,
          resendAvailableAt: cooldownUntil,
          expiresAt: otpExpiresAt,
        },
        $unset: {
          registrationProofHash: 1,
          registrationProofExpiresAt: 1,
        },
        $setOnInsert: { phone },
      },
      {
        returnDocument: "after",
        upsert: true,
        setDefaultsOnInsert: true,
      }
    );
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw new RegistrationOtpError(
        "Please wait before requesting another verification code.",
        429
      );
    }
    throw error;
  }

  if (!challenge) {
    throw new RegistrationOtpError(
      "Please wait before requesting another verification code.",
      429
    );
  }

  try {
    await sendUniSms(
      config,
      phone,
      `Your Havestra verification code is ${code}. It expires in 10 minutes.`
    );
  } catch (error) {
    console.error("[RegistrationOtp] SMS delivery failed", {
      errorName: error instanceof Error ? error.name : "Error",
    });
    try {
      await RegistrationOtpChallengeModel.updateOne(
        { phone, otpHash },
        { $unset: { otpHash: 1, otpExpiresAt: 1 } }
      );
    } catch (cleanupError) {
      console.error("[RegistrationOtp] Failed to clear undelivered challenge", {
        errorName:
          cleanupError instanceof Error ? cleanupError.name : "Error",
      });
    }
    if (error instanceof UniSmsError) {
      throw new RegistrationOtpError(error.message, 503);
    }
    throw error;
  }
}

export async function verifyRegistrationOtp(phone: string, code: string) {
  if (!isValidOtpPhone(phone) || !/^\d{6}$/.test(code)) {
    throw new RegistrationOtpError(
      "The verification code is invalid or expired.",
      400
    );
  }

  const now = new Date();
  const challenge = await RegistrationOtpChallengeModel.findOneAndUpdate(
    {
      phone,
      otpExpiresAt: { $gt: now },
      attempts: { $lt: MAX_SMS_OTP_ATTEMPTS },
    },
    { $inc: { attempts: 1 } },
    { returnDocument: "after" }
  ).select("+otpHash");

  if (!challenge?.otpHash || !hashesMatch(
    challenge.otpHash,
    hashOtpValue("registration-otp", phone, code)
  )) {
    throw new RegistrationOtpError(
      "The verification code is invalid or expired.",
      400
    );
  }

  const registrationProof = createSingleUseProof();
  const proofExpiresAt = new Date(Date.now() + OTP_PROOF_LIFETIME_MS);
  const proofHash = hashOtpValue("registration-proof", phone, registrationProof);
  const updatedChallenge =
    await RegistrationOtpChallengeModel.findOneAndUpdate(
      {
        _id: challenge._id,
        otpHash: challenge.otpHash,
        otpExpiresAt: { $gt: new Date() },
      },
      {
        $set: {
          registrationProofHash: proofHash,
          registrationProofExpiresAt: proofExpiresAt,
          expiresAt: proofExpiresAt,
        },
        $unset: { otpHash: 1, otpExpiresAt: 1 },
      },
      { returnDocument: "after" }
    );

  if (!updatedChallenge) {
    throw new RegistrationOtpError(
      "The verification code is invalid or expired.",
      400
    );
  }

  return registrationProof;
}

export async function consumeRegistrationProof(
  phone: string,
  registrationProof: string
) {
  if (!registrationProof || registrationProof.length > 256) return false;

  const result = await RegistrationOtpChallengeModel.deleteOne({
    phone,
    registrationProofHash: hashOtpValue(
      "registration-proof",
      phone,
      registrationProof
    ),
    registrationProofExpiresAt: { $gt: new Date() },
  });
  return result.deletedCount === 1;
}

export async function isRegistrationProofValid(
  phone: string,
  registrationProof: string
) {
  if (
    !isValidOtpPhone(phone) ||
    !registrationProof ||
    registrationProof.length > 256
  ) {
    return false;
  }

  const challenge = await RegistrationOtpChallengeModel.findOne({
    phone,
    registrationProofHash: hashOtpValue(
      "registration-proof",
      phone,
      registrationProof
    ),
    registrationProofExpiresAt: { $gt: new Date() },
  }).select("_id");

  return Boolean(challenge);
}
