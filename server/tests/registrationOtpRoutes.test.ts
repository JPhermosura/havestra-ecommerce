import express from "express";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../services/registrationOtp.js", () => ({
  consumeRegistrationProof: vi.fn(),
  isRegistrationProofValid: vi.fn(),
  RegistrationOtpError: class RegistrationOtpError extends Error {
    statusCode: number;
    constructor(message: string, statusCode: number) {
      super(message);
      this.statusCode = statusCode;
    }
  },
  requestRegistrationOtp: vi.fn(),
  verifyRegistrationOtp: vi.fn(),
}));

import {
  RegistrationOtpError,
  requestRegistrationOtp,
  verifyRegistrationOtp,
} from "../services/registrationOtp.js";
import authRouter from "../routes/auth.js";

function createApp() {
  const app = express();
  app.use(express.json());
  app.use("/api/auth", authRouter);
  return app;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe("registration OTP route rate limits", () => {
  it("limits OTP requests by client IP", async () => {
    vi.mocked(requestRegistrationOtp).mockResolvedValue(undefined);
    const app = createApp();

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await request(app)
        .post("/api/auth/register/otp/request")
        .send({ phone: "09123456780" });
      expect(response.status).toBe(202);
    }

    const limitedResponse = await request(app)
      .post("/api/auth/register/otp/request")
      .send({ phone: "09123456780" });

    expect(limitedResponse.status).toBe(429);
    expect(requestRegistrationOtp).toHaveBeenCalledTimes(5);
  });

  it("limits OTP verification attempts by client IP", async () => {
    vi.mocked(verifyRegistrationOtp).mockRejectedValue(
      new RegistrationOtpError("The verification code is invalid or expired.", 400)
    );
    const app = createApp();

    for (let attempt = 0; attempt < 10; attempt += 1) {
      const response = await request(app)
        .post("/api/auth/register/otp/verify")
        .send({ phone: "09123456780", code: "000000" });
      expect(response.status).toBe(400);
    }

    const limitedResponse = await request(app)
      .post("/api/auth/register/otp/verify")
      .send({ phone: "09123456780", code: "000000" });

    expect(limitedResponse.status).toBe(429);
    expect(verifyRegistrationOtp).toHaveBeenCalledTimes(10);
  });
});
