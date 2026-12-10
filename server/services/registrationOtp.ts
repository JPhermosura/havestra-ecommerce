import {
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from "node:crypto";
import { UserModel } from "../models/User.js";
import { RegistrationOtpChallengeModel } from "../models/RegistrationOtpChallenge.js";
import { getJwtSecret } from "../utils/jwtSecret.js";

const OTP_LIFETIME_MS = 10 * 60 * 1000;
const PROOF_LIFETIME_MS = 10 * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000;
const MAX_OTP_ATTEMPTS = 5;
const UNISMS_SMS_URL = "https://unismsapi.com/api/sms";

export class RegistrationOtpError extends Error {
  constructor(
    message: string,
    readonly statusCode: number
  ) {
    super(message);
    this.name = "RegistrationOtpError";
  }
}

function hashValue(purpose: string, phone: string, value: string) {
  return createHmac("sha256", getJwtSecret())
    .update(`${purpose}:${phone}:${value}`)
    .digest("hex");
}

function hashesMatch(left: string, right: string) {
  const leftBuffer = Buffer.from(left, "hex");
  const rightBuffer = Buffer.from(right, "hex");
  return (
    leftBuffer.length === rightBuffer.length &&
    timingSafeEqual(leftBuffer, rightBuffer)
  );
}

function getUniSmsConfig() {
  const apiKey = process.env.UNISMS_API_KEY?.trim();
  const senderId = process.env.UNISMS_SENDER_ID?.trim() || "Unisoft";
  if (!apiKey) {
    throw new RegistrationOtpError(
      "Phone verification is temporarily unavailable.",
      503
    );
  }

  return { apiKey, senderId };
}

async function sendUniSms(
  config: ReturnType<typeof getUniSmsConfig>,
  phone: string,
  code: string
) {
  let response: Response;
  try {
    response = await fetch(UNISMS_SMS_URL, {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${config.apiKey}:`).toString(
          "base64"
        )}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        recipient: phone,
        content: `Your Havestra verification code is ${code}. It expires in 10 minutes.`,
        sender_id: config.senderId,
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new RegistrationOtpError(
      "Could not deliver the verification code. Please try again later.",
      503
    );
  }

  if (!response.ok || response.status !== 201) {
    throw new RegistrationOtpError(
      "Could not deliver the verification code. Please try again later.",
      503
    );
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new RegistrationOtpError(
      "Could not deliver the verification code. Please try again later.",
      503
    );
  }
  if (
    typeof payload !== "object" ||
    payload === null ||
    !("message" in payload) ||
    typeof payload.message !== "object" ||
    payload.message === null ||
    !("status" in payload.message) ||
    payload.message.status !== "pending" ||
    !("fail_reason" in payload.message) ||
    payload.message.fail_reason != null
  ) {
    throw new RegistrationOtpError(
      "Could not deliver the verification code. Please try again later.",
      503
    );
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
  if (!/^09\d{9}$/.test(phone)) {
    throw new RegistrationOtpError(
      "Phone number must start with 09 and contain 11 digits.",
      400
    );
  }

  const config = getUniSmsConfig();
  const existingUser = await UserModel.findOne({ phone }).select("_id");
  if (existingUser) return;

  const now = new Date();
  const code = String(randomInt(100_000, 1_000_000));
  const otpExpiresAt = new Date(now.getTime() + OTP_LIFETIME_MS);
  const cooldownUntil = new Date(now.getTime() + RESEND_COOLDOWN_MS);
  const otpHash = hashValue("registration-otp", phone, code);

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
      { new: true, upsert: true, setDefaultsOnInsert: true }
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
    await sendUniSms(config, phone, code);
  } catch (error) {
    console.error("[RegistrationOtp] SMS delivery failed", {
      errorName: error instanceof Error ? error.name : "Error",
    });
    throw error;
  }
}

export async function verifyRegistrationOtp(phone: string, code: string) {
  if (!/^09\d{9}$/.test(phone) || !/^\d{6}$/.test(code)) {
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
      attempts: { $lt: MAX_OTP_ATTEMPTS },
    },
    { $inc: { attempts: 1 } },
    { new: true }
  ).select("+otpHash");

  if (!challenge?.otpHash || !hashesMatch(
    challenge.otpHash,
    hashValue("registration-otp", phone, code)
  )) {
    throw new RegistrationOtpError(
      "The verification code is invalid or expired.",
      400
    );
  }

  const registrationProof = randomBytes(32).toString("base64url");
  const proofExpiresAt = new Date(Date.now() + PROOF_LIFETIME_MS);
  const proofHash = hashValue("registration-proof", phone, registrationProof);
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
      { new: true }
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
    registrationProofHash: hashValue(
      "registration-proof",
      phone,
      registrationProof
    ),
    registrationProofExpiresAt: { $gt: new Date() },
  });
  return result.deletedCount === 1;
}
