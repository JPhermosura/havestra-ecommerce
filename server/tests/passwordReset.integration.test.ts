import bcrypt from "bcryptjs";
import express from "express";
import mongoose from "mongoose";
import request from "supertest";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { Router } from "express";
import { PasswordResetChallengeModel } from "../models/PasswordResetChallenge.js";
import { UserModel } from "../models/User.js";
import { hashOtpValue, hashPhoneIdentifier } from "../services/otpSecurity.js";
import {
  completePasswordReset,
  verifyPasswordResetOtp,
} from "../services/passwordReset.js";

const mongoUri = process.env.PASSWORD_RESET_TEST_MONGODB_URI;
const testSecret = "synthetic-password-reset-integration-secret";
const phones = {
  registered: "09123456780",
  unregistered: "09123456781",
  cooldown: "09123456782",
  phoneCap: "09123456783",
  attempts: "09123456784",
  expiredOtp: "09123456785",
  proof: "09123456786",
  concurrent: "09123456787",
  concurrentAttempts: "09123456788",
  buyer: "09123456789",
  seller: "09123456790",
  admin: "09123456791",
  deliveryFailure: "09123456792",
  missingConfig: "09123456793",
};
const testPhones = Object.values(phones);
const integrationDescribe = mongoUri ? describe : describe.skip;
vi.setConfig({ hookTimeout: 60_000, testTimeout: 60_000 });
const smsCodes = new Map<string, string>();
let authRouter: Router;
let smsRequestCount = 0;
let smsDeliveryFails = false;
let testIpSequence = 1;

const smsFetchMock = vi.fn(
  async (_input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    smsRequestCount += 1;
    const body = JSON.parse(String(init?.body)) as {
      recipient: string;
      content: string;
    };
    const code = /\b(\d{6})\b/.exec(body.content)?.[1];
    const phone = body.recipient.startsWith("+63")
      ? `0${body.recipient.slice(3)}`
      : body.recipient;
    if (code) smsCodes.set(phone, code);

    return new Response(
      JSON.stringify({
        message: {
          status: smsDeliveryFails ? "failed" : "pending",
          fail_reason: smsDeliveryFails ? "synthetic delivery failure" : null,
        },
      }),
      { status: smsDeliveryFails ? 503 : 201 }
    );
  }
);

function assertDisposableLocalMongoUri(uri: string) {
  if (uri !== "mongodb://127.0.0.1:27017/havestra_password_reset_test") {
    throw new Error(
      "PASSWORD_RESET_TEST_MONGODB_URI must be mongodb://127.0.0.1:27017/havestra_password_reset_test."
    );
  }
}

function createApp() {
  const app = express();
  app.set("trust proxy", 1);
  app.use(express.json());
  app.use("/api/auth", authRouter);
  return app;
}

function nextTestIp() {
  const octet = testIpSequence;
  testIpSequence += 1;
  return `198.51.100.${octet}`;
}

function phoneKeyFor(phone: string) {
  return hashPhoneIdentifier("password-reset-challenge", phone);
}

async function createUser(
  phone: string,
  role: "buyer" | "seller" | "admin" = "buyer"
) {
  await UserModel.create({
    phone,
    name: "Synthetic Test User",
    role,
    password: await bcrypt.hash("old-password", 10),
  });
}

async function requestCode(phone: string, ip = nextTestIp()) {
  const response = await request(createApp())
    .post("/api/auth/password-reset/otp/request")
    .set("X-Forwarded-For", ip)
    .send({ phone });
  if (response.status !== 202) {
    throw new Error(
      "The password-reset request did not return its generic response."
    );
  }
  const code = smsCodes.get(phone);
  if (!code) throw new Error("The mocked SMS provider did not capture a code.");
  return code;
}

async function seedOtpChallenge(phone: string, code: string) {
  const now = new Date();
  await PasswordResetChallengeModel.create({
    phoneKey: phoneKeyFor(phone),
    otpHash: hashOtpValue("password-reset-otp", phone, code),
    otpExpiresAt: new Date(now.getTime() + 10 * 60 * 1000),
    attempts: 0,
    resendAvailableAt: new Date(now.getTime() + 60 * 1000),
    requestCount: 1,
    requestWindowStartedAt: now,
    expiresAt: new Date(now.getTime() + 60 * 60 * 1000),
  });
}

integrationDescribe("password reset with disposable MongoDB", () => {
  beforeAll(async () => {
    assertDisposableLocalMongoUri(mongoUri!);
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("JWT_SECRET", testSecret);
    vi.stubEnv("UNISMS_API_KEY", "synthetic-password-reset-api-key");
    vi.stubEnv("UNISMS_SENDER_ID", "");
    vi.stubGlobal("fetch", smsFetchMock);
    await mongoose.connect(mongoUri!, { serverSelectionTimeoutMS: 3000 });
    await UserModel.init();
    await PasswordResetChallengeModel.init();
    const authModule = await import("../routes/auth.js");
    authRouter = authModule.default;
  }, 30_000);

  afterEach(async () => {
    await UserModel.deleteMany({ phone: { $in: testPhones } });
    await PasswordResetChallengeModel.deleteMany({
      phoneKey: { $in: testPhones.map(phoneKeyFor) },
    });
    smsCodes.clear();
    smsRequestCount = 0;
    smsDeliveryFails = false;
    smsFetchMock.mockClear();
  });

  afterAll(async () => {
    try {
      if (mongoose.connection.readyState === 1) {
        await mongoose.connection.dropDatabase();
      }
    } finally {
      await mongoose.disconnect();
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  }, 30_000);

  it("uses the same generic request response for registered and unregistered phones", async () => {
    await createUser(phones.registered);
    const app = createApp();
    const registeredResponse = await request(app)
      .post("/api/auth/password-reset/otp/request")
      .set("X-Forwarded-For", nextTestIp())
      .send({ phone: phones.registered });
    const unregisteredResponse = await request(app)
      .post("/api/auth/password-reset/otp/request")
      .set("X-Forwarded-For", nextTestIp())
      .send({ phone: phones.unregistered });

    expect(registeredResponse.status).toBe(202);
    expect(unregisteredResponse.status).toBe(202);
    expect(registeredResponse.body).toEqual(unregisteredResponse.body);
    expect(registeredResponse.body.message).not.toMatch(
      /(sent|delivered|successfully)/i
    );
    expect(smsRequestCount).toBe(1);
    expect(
      await PasswordResetChallengeModel.countDocuments({
        phoneKey: phoneKeyFor(phones.unregistered),
      })
    ).toBe(0);
    expect(await UserModel.countDocuments({ phone: phones.unregistered })).toBe(
      0
    );
  });

  it("enforces the resend cooldown without exposing account status", async () => {
    await createUser(phones.cooldown);
    const app = createApp();
    const first = await request(app)
      .post("/api/auth/password-reset/otp/request")
      .set("X-Forwarded-For", nextTestIp())
      .send({ phone: phones.cooldown });
    const second = await request(app)
      .post("/api/auth/password-reset/otp/request")
      .set("X-Forwarded-For", nextTestIp())
      .send({ phone: phones.cooldown });

    expect(first.status).toBe(202);
    expect(second.status).toBe(202);
    expect(first.body).toEqual(second.body);
    expect(smsRequestCount).toBe(1);
  });

  it("limits password-reset requests by client IP", async () => {
    await createUser(phones.registered);
    const app = createApp();
    const ip = nextTestIp();

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await request(app)
        .post("/api/auth/password-reset/otp/request")
        .set("X-Forwarded-For", ip)
        .send({ phone: phones.registered });
      expect(response.status).toBe(202);
    }

    const limitedResponse = await request(app)
      .post("/api/auth/password-reset/otp/request")
      .set("X-Forwarded-For", ip)
      .send({ phone: phones.registered });

    expect(limitedResponse.status).toBe(429);
    expect(smsRequestCount).toBe(1);
  });

  it("caps password-reset SMS requests per phone across different IPs", async () => {
    await createUser(phones.phoneCap);
    const app = createApp();
    await requestCode(phones.phoneCap);

    for (let count = 1; count < 5; count += 1) {
      await PasswordResetChallengeModel.updateOne(
        { phoneKey: phoneKeyFor(phones.phoneCap) },
        { $set: { resendAvailableAt: new Date(Date.now() - 1) } }
      );
      await requestCode(phones.phoneCap);
    }

    await PasswordResetChallengeModel.updateOne(
      { phoneKey: phoneKeyFor(phones.phoneCap) },
      { $set: { resendAvailableAt: new Date(Date.now() - 1) } }
    );
    const cappedResponse = await request(app)
      .post("/api/auth/password-reset/otp/request")
      .set("X-Forwarded-For", nextTestIp())
      .send({ phone: phones.phoneCap });

    expect(cappedResponse.status).toBe(202);
    expect(smsRequestCount).toBe(5);
  });

  it("expires OTPs and never permits more than five invalid attempts", async () => {
    await createUser(phones.attempts);
    const code = await requestCode(phones.attempts);
    const app = createApp();

    for (let attempt = 0; attempt < 6; attempt += 1) {
      const response = await request(app)
        .post("/api/auth/password-reset/otp/verify")
        .set("X-Forwarded-For", "198.51.100.100")
        .send({ phone: phones.attempts, code: "000000" });
      expect(response.status).toBe(400);
    }

    const challenge = await PasswordResetChallengeModel.findOne({
      phoneKey: phoneKeyFor(phones.attempts),
    }).select("+otpHash");
    expect(challenge?.attempts).toBe(5);
    expect(challenge?.otpHash).toBeTruthy();

    const exhaustedResponse = await request(app)
      .post("/api/auth/password-reset/otp/verify")
      .set("X-Forwarded-For", "198.51.100.100")
      .send({ phone: phones.attempts, code });
    expect(exhaustedResponse.status).toBe(400);

    await createUser(phones.expiredOtp);
    const expiredCode = await requestCode(phones.expiredOtp);
    await PasswordResetChallengeModel.updateOne(
      { phoneKey: phoneKeyFor(phones.expiredOtp) },
      { $set: { otpExpiresAt: new Date(Date.now() - 1) } }
    );
    const expiredResponse = await request(app)
      .post("/api/auth/password-reset/otp/verify")
      .set("X-Forwarded-For", nextTestIp())
      .send({ phone: phones.expiredOtp, code: expiredCode });
    expect(expiredResponse.status).toBe(400);
    const expiredChallenge = await PasswordResetChallengeModel.findOne({
      phoneKey: phoneKeyFor(phones.expiredOtp),
    }).select("+resetProofHash");
    expect(expiredChallenge?.resetProofHash).toBeUndefined();
  });

  it("prevents OTP and proof reuse, honors proof expiry, and accepts the new password", async () => {
    await createUser(phones.proof, "admin");
    const firstCode = await requestCode(phones.proof);
    const app = createApp();
    const verification = await request(app)
      .post("/api/auth/password-reset/otp/verify")
      .set("X-Forwarded-For", nextTestIp())
      .send({ phone: phones.proof, code: firstCode });
    expect(verification.status).toBe(200);
    const firstProof = verification.body.resetProof as string;
    expect(typeof firstProof).toBe("string");

    const reusedOtp = await request(app)
      .post("/api/auth/password-reset/otp/verify")
      .set("X-Forwarded-For", nextTestIp())
      .send({ phone: phones.proof, code: firstCode });
    expect(reusedOtp.status).toBe(400);

    await PasswordResetChallengeModel.updateOne(
      { phoneKey: phoneKeyFor(phones.proof) },
      { $set: { resetProofExpiresAt: new Date(Date.now() - 1) } }
    );
    const expiredProof = await request(app)
      .post("/api/auth/password-reset/complete")
      .set("X-Forwarded-For", nextTestIp())
      .send({
        phone: phones.proof,
        resetProof: firstProof,
        newPassword: "new-password",
      });
    expect(expiredProof.status).toBe(400);

    await PasswordResetChallengeModel.updateOne(
      { phoneKey: phoneKeyFor(phones.proof) },
      { $set: { resendAvailableAt: new Date(Date.now() - 1) } }
    );
    const secondCode = await requestCode(phones.proof);
    const secondVerification = await request(app)
      .post("/api/auth/password-reset/otp/verify")
      .set("X-Forwarded-For", nextTestIp())
      .send({ phone: phones.proof, code: secondCode });
    expect(secondVerification.status).toBe(200);
    const secondProof = secondVerification.body.resetProof as string;

    const completed = await request(app)
      .post("/api/auth/password-reset/complete")
      .set("X-Forwarded-For", nextTestIp())
      .send({
        phone: phones.proof,
        resetProof: secondProof,
        newPassword: "new-password",
      });
    expect(completed.status).toBe(200);

    const replay = await request(app)
      .post("/api/auth/password-reset/complete")
      .set("X-Forwarded-For", nextTestIp())
      .send({
        phone: phones.proof,
        resetProof: secondProof,
        newPassword: "another-password",
      });
    expect(replay.status).toBe(400);

    const oldLogin = await request(app)
      .post("/api/auth/login")
      .send({ phone: phones.proof, password: "old-password" });
    const newLogin = await request(app)
      .post("/api/auth/login")
      .send({ phone: phones.proof, password: "new-password" });
    expect(oldLogin.status).toBe(401);
    expect(newLogin.status).toBe(200);
    expect(newLogin.body.user.role).toBe("admin");
  });

  it("atomically allows only one concurrent OTP verification and proof consumption", async () => {
    await createUser(phones.concurrent);
    await seedOtpChallenge(phones.concurrent, "123456");

    const verifications = await Promise.allSettled(
      Array.from({ length: 20 }, () =>
        verifyPasswordResetOtp(phones.concurrent, "123456")
      )
    );
    const proofs = verifications
      .filter(
        (result): result is PromiseFulfilledResult<string> =>
          result.status === "fulfilled"
      )
      .map(result => result.value);

    expect(proofs).toHaveLength(1);
    const completions = await Promise.allSettled(
      Array.from({ length: 20 }, async (_, index) => {
        const password = `new-password-${index}`;
        await completePasswordReset(phones.concurrent, proofs[0], password);
        return password;
      })
    );
    const successfulPasswords = completions
      .filter(
        (result): result is PromiseFulfilledResult<string> =>
          result.status === "fulfilled"
      )
      .map(result => result.value);
    expect(successfulPasswords).toHaveLength(1);

    const user = await UserModel.findOne({ phone: phones.concurrent });
    expect(
      await bcrypt.compare(successfulPasswords[0], user!.password)
    ).toBe(true);
    expect(smsRequestCount).toBe(0);
  });

  it("caps simultaneous incorrect OTP attempts at five", async () => {
    await seedOtpChallenge(phones.concurrentAttempts, "123456");

    const results = await Promise.allSettled(
      Array.from({ length: 20 }, () =>
        verifyPasswordResetOtp(phones.concurrentAttempts, "000000")
      )
    );
    const challenge = await PasswordResetChallengeModel.findOne({
      phoneKey: phoneKeyFor(phones.concurrentAttempts),
    }).select("+otpHash");

    expect(results.every(result => result.status === "rejected")).toBe(true);
    expect(challenge?.attempts).toBe(5);
  });

  it("preserves Buyer, Seller, and Admin phone/password login", async () => {
    await createUser(phones.buyer, "buyer");
    await createUser(phones.seller, "seller");
    await createUser(phones.admin, "admin");
    const app = createApp();

    for (const [phone, role] of [
      [phones.buyer, "buyer"],
      [phones.seller, "seller"],
      [phones.admin, "admin"],
    ] as const) {
      const response = await request(app)
        .post("/api/auth/login")
        .send({ phone, password: "old-password" });
      expect(response.status).toBe(200);
      expect(response.body.user.role).toBe(role);
      expect(typeof response.body.token).toBe("string");
    }
  }, 15_000);

  it("does not create accounts when SMS delivery fails", async () => {
    await createUser(phones.deliveryFailure);
    smsDeliveryFails = true;
    const response = await request(createApp())
      .post("/api/auth/password-reset/otp/request")
      .set("X-Forwarded-For", nextTestIp())
      .send({ phone: phones.deliveryFailure });

    expect(response.status).toBe(202);
    expect(response.body.message).not.toMatch(
      /(sent|delivered|successfully)/i
    );
    expect(
      await UserModel.countDocuments({ phone: phones.deliveryFailure })
    ).toBe(1);
    expect(smsRequestCount).toBe(1);
    await vi.waitFor(async () => {
      const challenge = await PasswordResetChallengeModel.findOne({
        phoneKey: phoneKeyFor(phones.deliveryFailure),
      }).select("+otpHash");
      expect(challenge?.otpHash).toBeUndefined();
      expect(challenge?.resendAvailableAt.getTime()).toBeGreaterThan(Date.now());
    });
  });

  it("fails closed when UniSMS is not configured", async () => {
    vi.stubEnv("UNISMS_API_KEY", "");
    const response = await request(createApp())
      .post("/api/auth/password-reset/otp/request")
      .set("X-Forwarded-For", nextTestIp())
      .send({ phone: phones.missingConfig });

    expect(response.status).toBe(503);
    expect(smsRequestCount).toBe(0);
    expect(
      await UserModel.countDocuments({ phone: phones.missingConfig })
    ).toBe(0);
    vi.stubEnv("UNISMS_API_KEY", "synthetic-password-reset-api-key");
  });
});
