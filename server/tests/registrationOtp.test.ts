import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  userFindOne: vi.fn(),
  challengeFindOne: vi.fn(),
  challengeFindOneAndUpdate: vi.fn(),
  challengeUpdateOne: vi.fn(),
  challengeDeleteOne: vi.fn(),
}));

vi.mock("../models/User.js", () => ({
  UserModel: { findOne: mocks.userFindOne },
}));
vi.mock("../models/RegistrationOtpChallenge.js", () => ({
  RegistrationOtpChallengeModel: {
    findOne: mocks.challengeFindOne,
    findOneAndUpdate: mocks.challengeFindOneAndUpdate,
    updateOne: mocks.challengeUpdateOne,
    deleteOne: mocks.challengeDeleteOne,
  },
}));

import {
  consumeRegistrationProof,
  isRegistrationProofValid,
  RegistrationOtpError,
  requestRegistrationOtp,
  verifyRegistrationOtp,
} from "../services/registrationOtp.js";

const testSecret = "synthetic-otp-test-secret";
const testPhone = "09123456780";
const validTestCode = "123456";

function hashOtp(phone: string, code: string) {
  return createHmac("sha256", testSecret)
    .update(`registration-otp:${phone}:${code}`)
    .digest("hex");
}

function hashProof(phone: string, proof: string) {
  return createHmac("sha256", testSecret)
    .update(`registration-proof:${phone}:${proof}`)
    .digest("hex");
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("JWT_SECRET", testSecret);
  vi.stubEnv("UNISMS_API_KEY", "synthetic-test-api-key");
  vi.stubEnv("UNISMS_SENDER_ID", "");
  vi.stubGlobal("fetch", vi.fn());
});

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("registration OTP service", () => {
  it("sends a code to the documented UniSMS endpoint with Basic Auth and required fields", async () => {
    mocks.userFindOne.mockReturnValue({
      select: vi.fn().mockResolvedValue(null),
    });
    mocks.challengeFindOneAndUpdate.mockResolvedValue({ _id: "challenge-id" });
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 201,
      text: vi.fn().mockResolvedValue(
        JSON.stringify({ message: { status: "pending", fail_reason: null } })
      ),
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(requestRegistrationOtp(testPhone)).resolves.toBeUndefined();

    expect(mocks.challengeFindOneAndUpdate).toHaveBeenCalledOnce();
    expect(mocks.challengeFindOneAndUpdate.mock.calls[0][1].$set.otpHash).toMatch(
      /^[0-9a-f]{64}$/
    );
    expect(mocks.challengeFindOneAndUpdate.mock.calls[0][1].$set).not.toHaveProperty(
      "code"
    );
    expect(fetchMock).toHaveBeenCalledOnce();

    const [url, request] = fetchMock.mock.calls[0];
    expect(url).toBe("https://unismsapi.com/api/sms");
    expect(request.method).toBe("POST");
    expect(request.headers).toMatchObject({
      Authorization: `Basic ${Buffer.from(
        "synthetic-test-api-key:"
      ).toString("base64")}`,
      "Content-Type": "application/json",
    });
    const body = JSON.parse(request.body);
    expect(Object.keys(body).sort()).toEqual([
      "content",
      "recipient",
      "sender_id",
    ]);
    expect(body.recipient).toBe("+639123456780");
    expect(body.sender_id).toBe("Unisoft");
    expect(
      /^Your Havestra verification code is \d{6}\. It expires in 10 minutes\.$/.test(
        body.content
      )
    ).toBe(true);
  });

  it("fails closed when SMS configuration is missing", async () => {
    delete process.env.UNISMS_API_KEY;
    await expect(requestRegistrationOtp(testPhone)).rejects.toMatchObject({
      name: "RegistrationOtpError",
      statusCode: 503,
    });
    expect(mocks.challengeFindOneAndUpdate).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    {
      label: "non-success HTTP response",
      response: {
        ok: false,
        status: 422,
        text: vi.fn().mockResolvedValue(
          JSON.stringify({ error: "synthetic provider rejection" })
        ),
      },
    },
    {
      label: "provider-reported message failure",
      response: {
        ok: true,
        status: 201,
        text: vi.fn().mockResolvedValue(
          JSON.stringify({
            message: {
              status: "failed",
              fail_reason: "synthetic provider error",
            },
          })
        ),
      },
    },
  ])("rejects SMS delivery on $label", async ({ response }) => {
    mocks.userFindOne.mockReturnValue({
      select: vi.fn().mockResolvedValue(null),
    });
    mocks.challengeFindOneAndUpdate.mockResolvedValue({ _id: "challenge-id" });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response));

    await expect(requestRegistrationOtp(testPhone)).rejects.toMatchObject({
      name: "RegistrationOtpError",
      statusCode: 503,
      message: "Could not deliver the verification code. Please try again later.",
    });
    expect(mocks.challengeUpdateOne).toHaveBeenCalledWith(
      { phone: testPhone, otpHash: expect.any(String) },
      { $unset: { otpHash: 1, otpExpiresAt: 1 } }
    );
    expect(mocks.challengeDeleteOne).not.toHaveBeenCalled();
  });

  it("returns a proof once for a valid code and rejects invalid or reused proofs", async () => {
    const challenge = {
      _id: "challenge-id",
      otpHash: hashOtp(testPhone, validTestCode),
      attempts: 1,
    };
    mocks.challengeFindOneAndUpdate
      .mockReturnValueOnce({
        select: vi.fn().mockResolvedValue(challenge),
      })
      .mockResolvedValueOnce({ _id: "challenge-id" });

    const proof = await verifyRegistrationOtp(testPhone, validTestCode);
    expect(typeof proof).toBe("string");
    expect(proof.length).toBeGreaterThan(20);

    mocks.challengeDeleteOne
      .mockResolvedValueOnce({ deletedCount: 1 })
      .mockResolvedValueOnce({ deletedCount: 0 });
    await expect(consumeRegistrationProof(testPhone, proof)).resolves.toBe(true);
    await expect(consumeRegistrationProof(testPhone, proof)).resolves.toBe(false);
  });

  it("rejects an incorrect code and does not issue a proof", async () => {
    const challenge = {
      _id: "challenge-id",
      otpHash: hashOtp(testPhone, validTestCode),
    };
    mocks.challengeFindOneAndUpdate.mockReturnValueOnce({
      select: vi.fn().mockResolvedValue(challenge),
    });

    await expect(
      verifyRegistrationOtp(testPhone, "000000")
    ).rejects.toBeInstanceOf(RegistrationOtpError);
    expect(mocks.challengeFindOneAndUpdate).toHaveBeenCalledOnce();
  });

  it("rejects expired or exhausted OTP challenges before issuing proof", async () => {
    mocks.challengeFindOneAndUpdate.mockReturnValueOnce({
      select: vi.fn().mockResolvedValue(null),
    });

    await expect(
      verifyRegistrationOtp(testPhone, validTestCode)
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.challengeFindOneAndUpdate.mock.calls[0][0]).toMatchObject({
      otpExpiresAt: { $gt: expect.any(Date) },
      attempts: { $lt: 5 },
    });
  });

  it("rejects missing and expired proofs", async () => {
    await expect(consumeRegistrationProof(testPhone, "")).resolves.toBe(false);
    mocks.challengeDeleteOne.mockResolvedValue({ deletedCount: 0 });

    await expect(
      consumeRegistrationProof(testPhone, "expired-test-proof")
    ).resolves.toBe(false);
    expect(mocks.challengeDeleteOne.mock.calls[0][0]).toMatchObject({
      phone: testPhone,
      registrationProofExpiresAt: { $gt: expect.any(Date) },
    });
  });

  it("checks a registration proof without consuming it", async () => {
    const proof = "synthetic-registration-proof";
    const select = vi.fn().mockResolvedValue({ _id: "challenge-id" });
    mocks.challengeFindOne.mockReturnValue({ select });

    await expect(
      isRegistrationProofValid(testPhone, proof)
    ).resolves.toBe(true);

    const query = mocks.challengeFindOne.mock.calls[0][0];
    expect(query).toMatchObject({
      phone: testPhone,
      registrationProofHash: hashProof(testPhone, proof),
      registrationProofExpiresAt: { $gt: expect.any(Date) },
    });
    expect(select).toHaveBeenCalledWith("_id");
    expect(mocks.challengeDeleteOne).not.toHaveBeenCalled();
  });

  it("rejects malformed or oversized registration proofs without querying", async () => {
    await expect(isRegistrationProofValid("invalid-phone", "proof")).resolves.toBe(
      false
    );
    await expect(isRegistrationProofValid(testPhone, "")).resolves.toBe(false);
    await expect(
      isRegistrationProofValid(testPhone, "x".repeat(257))
    ).resolves.toBe(false);
    expect(mocks.challengeFindOne).not.toHaveBeenCalled();
  });

  it("turns duplicate challenge creation into a resend cooldown response", async () => {
    mocks.userFindOne.mockReturnValue({
      select: vi.fn().mockResolvedValue(null),
    });
    mocks.challengeFindOneAndUpdate.mockRejectedValue({ code: 11000 });

    await expect(requestRegistrationOtp(testPhone)).rejects.toMatchObject({
      statusCode: 429,
    });
    expect(fetch).not.toHaveBeenCalled();
  });
});
