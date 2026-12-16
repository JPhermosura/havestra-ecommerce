import express from "express";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UserModel } from "../models/User.js";
import { IdDocumentStorageUnavailableError } from "../services/supabaseIdDocumentStorage.js";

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

vi.mock("../services/idDocuments.js", () => ({
  checkNameConsistency: vi.fn(),
  deletePrivateIdImage: vi.fn(),
  IdImageValidationError: class IdImageValidationError extends Error {},
  maxIdFileBytes: 5 * 1024 * 1024,
  recognizeIdText: vi.fn(),
  savePrivateIdImage: vi.fn(),
  validateAndNormalizeIdImage: vi.fn(),
}));

import authRouter from "../routes/auth.js";
import {
  consumeRegistrationProof,
  isRegistrationProofValid,
} from "../services/registrationOtp.js";
import {
  checkNameConsistency,
  deletePrivateIdImage,
  recognizeIdText,
  savePrivateIdImage,
  validateAndNormalizeIdImage,
} from "../services/idDocuments.js";

let testIpSequence = 1;

function createApp() {
  const app = express();
  app.set("trust proxy", 1);
  app.use(express.json());
  app.use("/api/auth", authRouter);
  return app;
}

function sellerRegistrationRequest(app: express.Express, phone: string) {
  const ip = `198.51.100.${testIpSequence++}`;
  return request(app)
    .post("/api/auth/register")
    .set("X-Forwarded-For", ip)
    .field("phone", phone)
    .field("registrationProof", "synthetic-registration-proof")
    .field("password", "synthetic-password")
    .field("name", "Synthetic Seller")
    .field("role", "seller")
    .field("farmName", "Synthetic Farm")
    .field("farmLocation", "Synthetic Location")
    .field("idType", "National ID")
    .field("idConsent", "true")
    .attach("idFront", Buffer.from("synthetic-front"), {
      filename: "synthetic-front.jpg",
      contentType: "image/jpeg",
    })
    .attach("idBack", Buffer.from("synthetic-back"), {
      filename: "synthetic-back.jpg",
      contentType: "image/jpeg",
    });
}

function configureSuccessfulSellerStorage() {
  vi.mocked(isRegistrationProofValid).mockResolvedValue(true);
  vi.mocked(consumeRegistrationProof).mockResolvedValue(true);
  vi.mocked(validateAndNormalizeIdImage).mockResolvedValue(
    Buffer.from("normalized-synthetic-image")
  );
  vi.mocked(savePrivateIdImage)
    .mockResolvedValueOnce("synthetic-front-key")
    .mockResolvedValueOnce("synthetic-back-key");
  vi.mocked(deletePrivateIdImage).mockResolvedValue(undefined);
  vi.spyOn(UserModel, "findOne").mockResolvedValue(null as never);
  vi.spyOn(UserModel.prototype, "save").mockResolvedValue(undefined as never);
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

describe("registration reliability", () => {
  it("keeps optional OCR preview separate from account registration", async () => {
    vi.mocked(isRegistrationProofValid).mockResolvedValue(true);
    vi.mocked(validateAndNormalizeIdImage).mockResolvedValue(
      Buffer.from("normalized-synthetic-image")
    );
    vi.mocked(recognizeIdText).mockResolvedValue("Synthetic applicant text");

    const response = await request(createApp())
      .post("/api/auth/register/id-preview")
      .field("phone", "09123456780")
      .field("registrationProof", "synthetic-registration-proof")
      .attach("idFront", Buffer.from("synthetic-front"), {
        filename: "synthetic-front.jpg",
        contentType: "image/jpeg",
      });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      recognizedText: "Synthetic applicant text",
    });
    expect(response.headers["cache-control"]).toContain("no-store");
    expect(recognizeIdText).toHaveBeenCalledOnce();
    expect(consumeRegistrationProof).not.toHaveBeenCalled();
  });

  it("does not run optional OCR without a valid registration proof", async () => {
    vi.mocked(isRegistrationProofValid).mockResolvedValue(false);

    const response = await request(createApp())
      .post("/api/auth/register/id-preview")
      .field("phone", "09123456780")
      .field("registrationProof", "invalid-proof")
      .attach("idFront", Buffer.from("synthetic-front"), {
        filename: "synthetic-front.jpg",
        contentType: "image/jpeg",
      });

    expect(response.status).toBe(403);
    expect(recognizeIdText).not.toHaveBeenCalled();
  });

  it.each(["slow", "unavailable"] as const)(
    "creates a pending Seller without waiting for %s OCR",
    async ocrBehavior => {
      configureSuccessfulSellerStorage();
      let savedSeller: InstanceType<typeof UserModel> | undefined;
      vi.spyOn(UserModel.prototype, "save").mockImplementation(
        async function (this: InstanceType<typeof UserModel>) {
          savedSeller = this;
          return undefined as never;
        }
      );
      if (ocrBehavior === "slow") {
        vi.mocked(checkNameConsistency).mockImplementation(
          () => new Promise(() => undefined)
        );
      } else {
        vi.mocked(checkNameConsistency).mockRejectedValue(
          new Error("Synthetic OCR failure")
        );
      }

      const response = await sellerRegistrationRequest(
        createApp(),
        `09${String(testIpSequence).padStart(9, "0")}`
      ).timeout({ deadline: 3000 });

      expect(response.status).toBe(201);
      expect(response.body.user).toMatchObject({
        role: "seller",
        isIdVerified: false,
        idVerificationStatus: "pending_review",
      });
      expect(savedSeller?.isSellerApproved).toBe(false);
      expect(checkNameConsistency).not.toHaveBeenCalled();
      expect(consumeRegistrationProof).toHaveBeenCalledOnce();
    }
  );

  it("keeps the registration proof reusable after storage failure and retries safely", async () => {
    vi.mocked(isRegistrationProofValid).mockResolvedValue(true);
    vi.mocked(consumeRegistrationProof).mockResolvedValue(true);
    vi.mocked(validateAndNormalizeIdImage).mockResolvedValue(
      Buffer.from("normalized-synthetic-image")
    );
    vi.mocked(savePrivateIdImage)
      .mockResolvedValueOnce("synthetic-front-key")
      .mockRejectedValueOnce(new IdDocumentStorageUnavailableError())
      .mockResolvedValueOnce("retry-front-key")
      .mockResolvedValueOnce("retry-back-key");
    vi.mocked(deletePrivateIdImage).mockResolvedValue(undefined);
    vi.spyOn(UserModel, "findOne").mockResolvedValue(null as never);
    vi.spyOn(UserModel.prototype, "save").mockResolvedValue(undefined as never);
    const app = createApp();
    const phone = `09${String(testIpSequence).padStart(9, "0")}`;

    const failedAttempt = await sellerRegistrationRequest(app, phone);
    expect(failedAttempt.status).toBe(503);
    expect(consumeRegistrationProof).not.toHaveBeenCalled();
    expect(deletePrivateIdImage).toHaveBeenCalledWith("synthetic-front-key");

    const retry = await sellerRegistrationRequest(app, phone);
    expect(retry.status).toBe(201);
    expect(UserModel.prototype.save).toHaveBeenCalledOnce();
    expect(consumeRegistrationProof).toHaveBeenCalledOnce();
  });

  it("does not upload or delete documents when the phone already belongs to an account", async () => {
    vi.spyOn(UserModel, "findOne").mockResolvedValue({
      _id: "existing-seller",
      role: "seller",
    } as never);

    const response = await sellerRegistrationRequest(
      createApp(),
      `09${String(testIpSequence).padStart(9, "0")}`
    );

    expect(response.status).toBe(409);
    expect(savePrivateIdImage).not.toHaveBeenCalled();
    expect(deletePrivateIdImage).not.toHaveBeenCalled();
    expect(consumeRegistrationProof).not.toHaveBeenCalled();
  });

  it("cleans up only this request's files when the unique phone index wins a race", async () => {
    configureSuccessfulSellerStorage();
    vi.spyOn(UserModel.prototype, "save").mockRejectedValue({ code: 11000 });
    vi.spyOn(UserModel, "findById").mockResolvedValue(null as never);

    const response = await sellerRegistrationRequest(
      createApp(),
      `09${String(testIpSequence).padStart(9, "0")}`
    );

    expect(response.status).toBe(409);
    expect(deletePrivateIdImage).toHaveBeenCalledTimes(2);
    expect(deletePrivateIdImage).toHaveBeenCalledWith("synthetic-front-key");
    expect(deletePrivateIdImage).toHaveBeenCalledWith("synthetic-back-key");
    expect(consumeRegistrationProof).not.toHaveBeenCalled();
  });

  it("preserves uploaded documents when account persistence cannot be verified", async () => {
    configureSuccessfulSellerStorage();
    vi.spyOn(UserModel.prototype, "save").mockRejectedValue(
      new Error("Synthetic database write failure")
    );
    vi.spyOn(UserModel, "findById").mockRejectedValue(
      new Error("Synthetic database read failure")
    );

    const response = await sellerRegistrationRequest(
      createApp(),
      `09${String(testIpSequence).padStart(9, "0")}`
    );

    expect(response.status).toBe(500);
    expect(response.body.error).toContain("Contact support");
    expect(deletePrivateIdImage).not.toHaveBeenCalled();
    expect(consumeRegistrationProof).not.toHaveBeenCalled();
  });
});
