import { createHmac } from "node:crypto";
import mongoose from "mongoose";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { RegistrationOtpChallengeModel } from "../models/RegistrationOtpChallenge.js";
import {
  consumeRegistrationProof,
  verifyRegistrationOtp,
} from "../services/registrationOtp.js";

const mongoUri = process.env.OTP_TEST_MONGODB_URI;
const testSecret = "synthetic-otp-concurrency-test-secret";
const validPhone = "09123456780";
const invalidPhone = "09123456781";
const validCode = "123456";
const testPhones = [validPhone, invalidPhone];
const integrationDescribe = mongoUri ? describe : describe.skip;

function assertDisposableLocalMongoUri(uri: string) {
  if (uri !== "mongodb://127.0.0.1:27017/havestra_otp_concurrency_test") {
    throw new Error(
      "OTP_TEST_MONGODB_URI must be mongodb://127.0.0.1:27017/havestra_otp_concurrency_test."
    );
  }
}

function hashOtp(phone: string, code: string) {
  return createHmac("sha256", testSecret)
    .update(`registration-otp:${phone}:${code}`)
    .digest("hex");
}

async function seedChallenge(phone: string) {
  const now = new Date();
  await RegistrationOtpChallengeModel.create({
    phone,
    otpHash: hashOtp(phone, validCode),
    otpExpiresAt: new Date(now.getTime() + 10 * 60 * 1000),
    attempts: 0,
    resendAvailableAt: new Date(now.getTime() + 60 * 1000),
    expiresAt: new Date(now.getTime() + 10 * 60 * 1000),
  });
}

integrationDescribe("registration OTP MongoDB concurrency", () => {
  beforeAll(async () => {
    assertDisposableLocalMongoUri(mongoUri!);
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("JWT_SECRET", testSecret);
    await mongoose.connect(mongoUri!, { serverSelectionTimeoutMS: 3000 });
    await RegistrationOtpChallengeModel.init();
    await RegistrationOtpChallengeModel.deleteMany({
      phone: { $in: testPhones },
    });
  });

  afterAll(async () => {
    try {
      if (mongoose.connection.readyState === 1) {
        await mongoose.connection.dropDatabase();
      }
    } finally {
      await mongoose.disconnect();
      vi.unstubAllEnvs();
    }
  });

  it("issues exactly one proof for simultaneous valid requests and consumes it once", async () => {
    await seedChallenge(validPhone);

    const results = await Promise.allSettled(
      Array.from({ length: 20 }, () =>
        verifyRegistrationOtp(validPhone, validCode)
      )
    );
    const proofs = results
      .filter(
        (result): result is PromiseFulfilledResult<string> =>
          result.status === "fulfilled"
      )
      .map(result => result.value);

    expect(proofs).toHaveLength(1);
    expect(
      await consumeRegistrationProof(validPhone, proofs[0])
    ).toBe(true);
    expect(
      await consumeRegistrationProof(validPhone, proofs[0])
    ).toBe(false);
  });

  it("does not increment attempts past five under simultaneous invalid requests", async () => {
    await seedChallenge(invalidPhone);

    const results = await Promise.allSettled(
      Array.from({ length: 20 }, () =>
        verifyRegistrationOtp(invalidPhone, "000000")
      )
    );
    const challenge = await RegistrationOtpChallengeModel.findOne({
      phone: invalidPhone,
    }).select("+otpHash");

    expect(results.every(result => result.status === "rejected")).toBe(true);
    expect(challenge?.attempts).toBe(5);
  });
});
