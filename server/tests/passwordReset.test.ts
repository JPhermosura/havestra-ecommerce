import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  userFindOne: vi.fn(),
  challengeUpdateOne: vi.fn(),
  challengeFindOneAndUpdate: vi.fn(),
  getUniSmsConfig: vi.fn(),
  sendUniSms: vi.fn(),
}));

vi.mock("../models/User.js", () => ({
  UserModel: { findOne: mocks.userFindOne },
}));
vi.mock("../models/PasswordResetChallenge.js", () => ({
  PasswordResetChallengeModel: {
    updateOne: mocks.challengeUpdateOne,
    findOneAndUpdate: mocks.challengeFindOneAndUpdate,
  },
}));
vi.mock("../services/uniSms.js", () => ({
  getUniSmsConfig: mocks.getUniSmsConfig,
  sendUniSms: mocks.sendUniSms,
  UniSmsError: class UniSmsError extends Error {},
}));

import { requestPasswordResetOtp } from "../services/passwordReset.js";

const testPhone = "09123456780";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("JWT_SECRET", "synthetic-password-reset-test-secret");
  mocks.userFindOne.mockReturnValue({
    select: vi.fn().mockResolvedValue({ _id: "synthetic-user-id" }),
  });
  mocks.challengeUpdateOne.mockResolvedValue({});
  mocks.challengeFindOneAndUpdate.mockResolvedValue({
    _id: "synthetic-challenge-id",
  });
  mocks.getUniSmsConfig.mockReturnValue({
    apiKey: "synthetic-unisms-api-key",
    senderId: "Unisoft",
  });
  mocks.sendUniSms.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("password reset OTP delivery", () => {
  it("sends an OTP for an existing account without deleting the challenge", async () => {
    await expect(requestPasswordResetOtp(testPhone)).resolves.toBeUndefined();
    await vi.waitFor(() => expect(mocks.sendUniSms).toHaveBeenCalledOnce());

    expect(mocks.challengeUpdateOne).toHaveBeenCalledOnce();
  });

  it("clears only the undelivered challenge when SMS delivery fails", async () => {
    mocks.sendUniSms.mockRejectedValue(new Error("synthetic delivery failure"));
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);

    await expect(requestPasswordResetOtp(testPhone)).resolves.toBeUndefined();
    await vi.waitFor(() =>
      expect(mocks.challengeUpdateOne).toHaveBeenCalledTimes(2)
    );

    expect(mocks.challengeUpdateOne.mock.calls[1]).toEqual([
      { phoneKey: expect.any(String), otpHash: expect.any(String) },
      { $unset: { otpHash: 1, otpExpiresAt: 1 } },
    ]);
    expect(JSON.stringify(log.mock.calls)).not.toContain(testPhone);
  });
});
