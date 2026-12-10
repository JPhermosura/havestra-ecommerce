import {
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from "node:crypto";
import { getJwtSecret } from "../utils/jwtSecret.js";

export const SMS_OTP_LIFETIME_MS = 10 * 60 * 1000;
export const OTP_PROOF_LIFETIME_MS = 10 * 60 * 1000;
export const SMS_OTP_RESEND_COOLDOWN_MS = 60 * 1000;
export const MAX_SMS_OTP_ATTEMPTS = 5;
export const OTP_PHONE_REQUEST_WINDOW_MS = 60 * 60 * 1000;
export const MAX_PHONE_OTP_REQUESTS_PER_WINDOW = 5;

export function createSixDigitOtp() {
  return String(randomInt(100_000, 1_000_000));
}

export function createSingleUseProof() {
  return randomBytes(32).toString("base64url");
}

export function hashOtpValue(purpose: string, phone: string, value: string) {
  return createHmac("sha256", getJwtSecret())
    .update(`${purpose}:${phone}:${value}`)
    .digest("hex");
}

export function hashPhoneIdentifier(purpose: string, phone: string) {
  return createHmac("sha256", getJwtSecret())
    .update(`${purpose}:${phone}`)
    .digest("hex");
}

export function hashesMatch(left: string, right: string) {
  const leftBuffer = Buffer.from(left, "hex");
  const rightBuffer = Buffer.from(right, "hex");
  return (
    leftBuffer.length === rightBuffer.length &&
    timingSafeEqual(leftBuffer, rightBuffer)
  );
}

export function isValidOtpPhone(phone: string) {
  return /^09\d{9}$/.test(phone);
}
