import bcrypt from "bcryptjs";
import { Router, type Request, type RequestHandler, type Response } from "express";
import multer from "multer";
import rateLimit from "express-rate-limit";
import jwt from "jsonwebtoken";
import { UserModel } from "../models/User.js";
import { requireAuth, AuthRequest } from "../middleware/auth.js";
import {
  checkNameConsistency,
  deletePrivateIdImage,
  IdImageValidationError,
  maxIdFileBytes,
  recognizeIdText,
  savePrivateIdImage,
  validateAndNormalizeIdImage,
} from "../services/idDocuments.js";
import { getSumsubSettings, submitSumsubVerification } from "../services/sumsubVerification.js";
import { canResubmitIdDocuments, pickUserEditableProfileFields } from "../services/verificationPolicy.js";
import { ID_DOCUMENT_RETENTION_DAYS } from "../../shared/const.js";
import { getJwtSecret } from "../utils/jwtSecret.js";
import { IdDocumentStorageUnavailableError } from "../services/supabaseIdDocumentStorage.js";
import {
  consumeRegistrationProof,
  isRegistrationProofValid,
  RegistrationOtpError,
  requestRegistrationOtp,
  verifyRegistrationOtp,
} from "../services/registrationOtp.js";
import {
  completePasswordReset,
  PasswordResetError,
  requestPasswordResetOtp,
  verifyPasswordResetOtp,
} from "../services/passwordReset.js";

const JWT_SECRET = getJwtSecret();
const JWT_EXPIRES_IN = "7d";

function createJwtToken(userId: string) {
  return jwt.sign({ userId }, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN });
}

function sanitizeUser(user: any) {
  const idVerificationStatus = user.idVerificationStatus ||
    (user.isIdVerified ? "verified" : user.idFrontImage || user.idFrontDocumentId ? "pending_review" : "not_submitted");
  return {
    id: user._id,
    email: user.email,
    name: user.name,
    role: user.role,
    phone: user.phone,
    address: user.address,
    city: user.city,
    country: user.country,
    zipCode: user.zipCode,
    isFarmer: user.isFarmer,
    farmName: user.farmName,
    farmLocation: user.farmLocation,
    idType: user.idType,
    isIdVerified: user.isIdVerified,
    idVerificationStatus,
    idNameConsistent: user.idNameConsistent ?? null,
    farmType: user.farmType,
    certifications: user.certifications,
    farmDescription: user.farmDescription,
    farmImages: user.farmImages,
    yearsOfExperience: user.yearsOfExperience,
    contactInfo: user.contactInfo,
    cart: user.cart,
    wishlist: user.wishlist,
  };
}

const router = Router();
const loginIpRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  message: { error: "Too many login attempts from this network. Please try again later." },
});
const loginPhoneRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  keyGenerator: req => `phone:${String(req.body?.phone ?? "").trim()}`,
  skip: req => !/^09\d{9}$/.test(String(req.body?.phone ?? "").trim()),
  message: { error: "Too many login attempts for this account. Please try again later." },
});
const identityRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many registration attempts. Please try again later." },
});
const retryRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 3,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many ID resubmissions. Please try again later." },
});
const registrationOtpRequestRateLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many verification code requests. Please try again later." },
});
const registrationOtpVerifyRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many verification attempts. Please try again later." },
});
const idOcrPreviewRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many ID preview requests. Please try again later." },
});
const passwordResetRequestRateLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many password reset requests. Please try again later." },
});
const passwordResetVerifyRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many verification attempts. Please try again later." },
});
const passwordResetCompleteRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many password reset attempts. Please try again later." },
});
const idUploadParser = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxIdFileBytes, fieldSize: 16 * 1024, fields: 12, files: 2, parts: 14 },
}).fields([
  { name: "idFront", maxCount: 1 },
  { name: "idBack", maxCount: 1 },
]);

const parseIdUpload: RequestHandler = (req, res, next) => {
  idUploadParser(req, res, error => {
    if (!error) return next();
    const maximumSizeMb = Math.floor(maxIdFileBytes / (1024 * 1024));
    const message = error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE"
      ? `Each ID photo must be ${maximumSizeMb} MB or smaller.`
      : "Upload exactly one front and one back ID image.";
    return res.status(400).json({ error: message });
  });
};

async function sendIdOcrPreview(req: Request, res: Response) {
  const files = req.files as Record<string, Express.Multer.File[]> | undefined;
  const uploadedImages = [files?.idFront?.[0], files?.idBack?.[0]].filter(
    (file): file is Express.Multer.File => Boolean(file)
  );
  if (uploadedImages.length === 0) {
    return res.status(400).json({ error: "Capture at least one ID side first." });
  }

  try {
    const normalizedImages: Buffer[] = [];
    for (const file of uploadedImages) {
      normalizedImages.push(
        await validateAndNormalizeIdImage(file.buffer, file.mimetype)
      );
    }

    const [firstImage, ...remainingImages] = normalizedImages;
    const recognizedText = await recognizeIdText([
      firstImage,
      ...remainingImages,
    ]);
    res.set({
      "Cache-Control": "private, no-store",
      Pragma: "no-cache",
      "X-Content-Type-Options": "nosniff",
    });
    return res.json({ recognizedText });
  } catch (error) {
    if (error instanceof IdImageValidationError) {
      return res.status(400).json({ error: error.message });
    }
    console.error("[ID.OCRPreview] Processing failed", {
      errorName: error instanceof Error ? error.name : "Error",
    });
    return res.status(500).json({ error: "Could not review the captured ID." });
  }
}

function getUploadedIdDocuments(req: Request, idType?: string) {
  const files = req.files as Record<string, Express.Multer.File[]> | undefined;
  const front = files?.idFront?.[0];
  const back = files?.idBack?.[0];
  if (!front && !back) {
    return null;
  }
  const isPassport = String(idType || "").trim().toLowerCase() === "passport";
  if (!front || (!isPassport && !back)) {
    throw new IdImageValidationError(
      isPassport
        ? "Upload the passport information/photo page."
        : "Upload both the front and back sides of your ID."
    );
  }
  if (isPassport && back) {
    throw new IdImageValidationError(
      "A passport submission requires only its information/photo page."
    );
  }
  return { front, back };
}

async function normalizeIdDocuments(req: Request, idType?: string) {
  const uploadedDocuments = getUploadedIdDocuments(req, idType);
  if (!uploadedDocuments) {
    throw new IdImageValidationError("ID document images are required.");
  }
  const frontBuffer = await validateAndNormalizeIdImage(
    uploadedDocuments.front.buffer,
    uploadedDocuments.front.mimetype
  );
  const backBuffer = uploadedDocuments.back
    ? await validateAndNormalizeIdImage(
        uploadedDocuments.back.buffer,
        uploadedDocuments.back.mimetype
      )
    : undefined;
  return { frontBuffer, backBuffer };
}

async function cleanupRegistrationDocuments(documentKeys: string[]) {
  const results = await Promise.allSettled(
    documentKeys.map(documentKey => deletePrivateIdImage(documentKey))
  );
  const failedCount = results.filter(result => result.status === "rejected").length;
  if (failedCount > 0) {
    console.error("[Auth.Register] Temporary ID document cleanup failed", {
      count: failedCount,
    });
  }
}

async function consumeRegistrationProofAfterSave(
  phone: string,
  registrationProof: string
) {
  try {
    const consumed = await consumeRegistrationProof(phone, registrationProof);
    if (!consumed) {
      console.warn("[Auth.Register] Saved account proof was not consumed");
    }
  } catch (error) {
    console.error("[Auth.Register] Saved account proof cleanup failed", {
      errorName: error instanceof Error ? error.name : "Error",
    });
  }
}

router.post("/login", loginIpRateLimit, loginPhoneRateLimit, async (req, res) => {
  try {
    const { phone, password } = req.body;
    if (!phone || !password) {
      return res.status(400).json({ error: "Phone number and password are required" });
    }

    const normalizedPhone = String(phone).trim();
    if (!/^09\d{9}$/.test(normalizedPhone)) {
      return res.status(400).json({ error: "Phone number must start with 09 and contain 11 digits" });
    }

    const user = await UserModel.findOne({ phone: normalizedPhone });
    if (!user) {
      return res.status(401).json({ error: "Invalid phone number or password" });
    }

    const validPassword = await bcrypt.compare(password, user.password);
    if (!validPassword) {
      return res.status(401).json({ error: "Invalid phone number or password" });
    }

    const token = createJwtToken(user._id.toString());
    return res.json({
      token,
      user: sanitizeUser(user),
    });
  } catch (err) {
    console.error("[Auth.Login] Unexpected error:", err);
    return res.status(500).json({ error: "Internal server error during login" });
  }
});

router.post(
  "/register/otp/request",
  registrationOtpRequestRateLimit,
  async (req, res) => {
    try {
      const phone = String(req.body?.phone || "").trim();
      await requestRegistrationOtp(phone);
      return res.status(202).json({
        message: "If this number can be registered, a verification code will be sent.",
      });
    } catch (error) {
      if (error instanceof RegistrationOtpError) {
        return res.status(error.statusCode).json({ error: error.message });
      }
      console.error("[RegistrationOtp] Request failed", {
        errorName: error instanceof Error ? error.name : "Error",
      });
      return res.status(500).json({ error: "Unable to request a verification code." });
    }
  }
);

router.post(
  "/register/otp/verify",
  registrationOtpVerifyRateLimit,
  async (req, res) => {
    try {
      const phone = String(req.body?.phone || "").trim();
      const code = String(req.body?.code || "").trim();
      const registrationProof = await verifyRegistrationOtp(phone, code);
      return res.json({ registrationProof });
    } catch (error) {
      if (error instanceof RegistrationOtpError) {
        return res.status(error.statusCode).json({ error: error.message });
      }
      console.error("[RegistrationOtp] Verification failed", {
        errorName: error instanceof Error ? error.name : "Error",
      });
      return res.status(500).json({ error: "Unable to verify the code." });
    }
  }
);

router.post(
  "/register/id-preview",
  idOcrPreviewRateLimit,
  parseIdUpload,
  async (req, res) => {
    try {
      const phone = String(req.body?.phone || "").trim();
      const registrationProof = String(req.body?.registrationProof || "");
      if (!(await isRegistrationProofValid(phone, registrationProof))) {
        return res.status(403).json({
          error: "Verify your phone number before reviewing ID text.",
        });
      }
      return sendIdOcrPreview(req, res);
    } catch (error) {
      console.error("[ID.OCRPreview] Registration proof check failed", {
        errorName: error instanceof Error ? error.name : "Error",
      });
      return res.status(500).json({ error: "Could not review the captured ID." });
    }
  }
);

router.post(
  "/password-reset/otp/request",
  passwordResetRequestRateLimit,
  async (req, res) => {
    try {
      const phone = String(req.body?.phone || "").trim();
      await requestPasswordResetOtp(phone);
      return res.status(202).json({
        message:
          "If an account exists for this number, the request has been received. " +
          "If you don't receive a code, wait before requesting another.",
      });
    } catch (error) {
      if (error instanceof PasswordResetError) {
        return res.status(error.statusCode).json({ error: error.message });
      }
      console.error("[PasswordReset] Request failed", {
        errorName: error instanceof Error ? error.name : "Error",
      });
      return res.status(500).json({ error: "Unable to request a password reset code." });
    }
  }
);

router.post(
  "/password-reset/otp/verify",
  passwordResetVerifyRateLimit,
  async (req, res) => {
    try {
      const phone = String(req.body?.phone || "").trim();
      const code = String(req.body?.code || "").trim();
      const resetProof = await verifyPasswordResetOtp(phone, code);
      return res.json({ resetProof });
    } catch (error) {
      if (error instanceof PasswordResetError) {
        return res.status(error.statusCode).json({ error: error.message });
      }
      console.error("[PasswordReset] Verification failed", {
        errorName: error instanceof Error ? error.name : "Error",
      });
      return res.status(500).json({ error: "Unable to verify the code." });
    }
  }
);

router.post(
  "/password-reset/complete",
  passwordResetCompleteRateLimit,
  async (req, res) => {
    try {
      const phone = String(req.body?.phone || "").trim();
      const resetProof = String(req.body?.resetProof || "");
      const newPassword = req.body?.newPassword;
      await completePasswordReset(phone, resetProof, newPassword);
      return res.json({ message: "Password reset successfully." });
    } catch (error) {
      if (error instanceof PasswordResetError) {
        return res.status(error.statusCode).json({ error: error.message });
      }
      console.error("[PasswordReset] Completion failed", {
        errorName: error instanceof Error ? error.name : "Error",
      });
      return res.status(500).json({ error: "Unable to reset the password." });
    }
  }
);

router.post("/register", identityRateLimit, parseIdUpload, async (req, res) => {
  const savedDocumentKeys: string[] = [];
  let createdUserId: string | undefined;
  let normalizedPhone: string | undefined;
  let providedRegistrationProof = "";
  let registrationProofConsumptionAttempted = false;
  try {
    const {
      phone,
      password,
      name,
      role = "buyer",
      email,
      farmName,
      farmLocation,
      idType,
      idConsent,
      registrationProof,
    } = req.body;

    const normalizedRole = String(role || "buyer").trim().toLowerCase();
    if (normalizedRole !== "buyer" && normalizedRole !== "seller") {
      return res.status(400).json({ error: "Choose Buyer or Seller to register." });
    }
    const uploadedIdDocuments = getUploadedIdDocuments(req, String(idType || ""));
    if (!phone || !password || !name) {
      return res.status(400).json({ error: "Name, phone, and password are required." });
    }
    if (normalizedRole === "seller" && !uploadedIdDocuments) {
      return res.status(400).json({
        error:
          String(idType || "").trim().toLowerCase() === "passport"
            ? "Seller registration requires the passport information/photo page."
            : "Seller registration requires both sides of a government ID.",
      });
    }
    if (uploadedIdDocuments && (!idType || idConsent !== "true")) {
      return res.status(400).json({
        error: "ID type and consent are required when submitting ID photos.",
      });
    }
    if (typeof password !== "string" || password.length < 6) {
      return res.status(400).json({ error: "Password must be at least 6 characters." });
    }
    if (String(name).trim().length < 2 || String(name).trim().length > 100) {
      return res.status(400).json({ error: "Name must be between 2 and 100 characters." });
    }
    const supportedIdTypes = new Set([
      "Driver's License",
      "Passport",
      "National ID",
      "Company ID",
      "Other",
    ]);
    if (uploadedIdDocuments && !supportedIdTypes.has(String(idType).trim())) {
      return res.status(400).json({ error: "Choose a supported ID type." });
    }
    if (normalizedRole === "seller" && (!String(farmName || "").trim() || !String(farmLocation || "").trim())) {
      return res.status(400).json({ error: "Seller registration requires a farm name and location." });
    }

    normalizedPhone = String(phone).trim();
    providedRegistrationProof = String(registrationProof || "");
    if (!/^09\d{9}$/.test(normalizedPhone)) {
      return res.status(400).json({ error: "Phone number must start with 09 and contain 11 digits" });
    }

    const existingPhone = await UserModel.findOne({ phone: normalizedPhone });
    if (existingPhone) {
      return res.status(409).json({ error: "Phone number already registered." });
    }

    let normalizedEmail: string | undefined;
    if (email) {
      normalizedEmail = String(email).toLowerCase().trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
        return res.status(400).json({ error: "Please enter a valid email address" });
      }

      const existingEmail = await UserModel.findOne({ email: normalizedEmail });
      if (existingEmail) {
        return res.status(409).json({ error: "Email is already registered." });
      }
    }

    const proofIsValid = await isRegistrationProofValid(
      normalizedPhone,
      providedRegistrationProof
    );
    if (!proofIsValid) {
      return res.status(400).json({
        error: "Verify your phone number before creating an account.",
      });
    }

    let frontBuffer: Buffer | undefined;
    let backBuffer: Buffer | undefined;
    let idNameConsistent: boolean | null = null;
    let frontDocumentId: string | undefined;
    let backDocumentId: string | undefined;
    if (uploadedIdDocuments) {
      ({ frontBuffer, backBuffer } = await normalizeIdDocuments(
        req,
        String(idType)
      ));
      frontDocumentId = await savePrivateIdImage(frontBuffer);
      savedDocumentKeys.push(frontDocumentId);
      if (backBuffer) {
        backDocumentId = await savePrivateIdImage(backBuffer);
        savedDocumentKeys.push(backDocumentId);
      }
    }
    const hashedPassword = await bcrypt.hash(password, 10);
    const now = new Date();

    const user = new UserModel({
      phone: normalizedPhone,
      email: normalizedEmail,
      password: hashedPassword,
      name: String(name).trim(),
      role: normalizedRole,
      isFarmer: normalizedRole === "seller",
      isSellerApproved: normalizedRole !== "seller",
      phoneVerifiedAt: now,
      farmName: normalizedRole === "seller" ? String(farmName).trim() : undefined,
      farmLocation: normalizedRole === "seller" ? String(farmLocation).trim() : undefined,
      idType: uploadedIdDocuments ? String(idType).trim() : undefined,
      idFrontDocumentId: frontDocumentId,
      idBackDocumentId: backDocumentId,
      isIdVerified: false,
      idVerificationStatus: uploadedIdDocuments ? "pending_review" : "not_submitted",
      idNameConsistent,
      idRetryAllowed: uploadedIdDocuments ? Boolean(getSumsubSettings()) : false,
      ...(uploadedIdDocuments
        ? {
            idSubmittedAt: now,
            idConsentAt: now,
            idConsentVersion: "id-processing-v1",
            idDocumentsExpiresAt: new Date(
              now.getTime() + ID_DOCUMENT_RETENTION_DAYS * 24 * 60 * 60 * 1000
            ),
          }
        : {}),
      cart: [],
      wishlist: [],
    });

    createdUserId = user._id.toString();
    await user.save();
    registrationProofConsumptionAttempted = true;
    await consumeRegistrationProofAfterSave(
      normalizedPhone,
      providedRegistrationProof
    );
    const sumsubSettings = getSumsubSettings();
    let identityMessage = uploadedIdDocuments
      ? "Identity review is pending."
      : "ID submission is optional for buyer accounts.";
    if (sumsubSettings && uploadedIdDocuments && frontBuffer) {
      try {
        const applicantId = await submitSumsubVerification(sumsubSettings, {
          externalUserId: user._id.toString(),
          name: user.name,
          phone: normalizedPhone,
          idType: String(idType).trim(),
          front: frontBuffer,
          ...(backBuffer ? { back: backBuffer } : {}),
          onApplicantId: async id => {
            user.idProviderApplicantId = id;
            await user.save();
          },
        });
        user.idProviderApplicantId = applicantId;
        user.idVerificationStatus = "pending";
        user.idRetryAllowed = false;
        await user.save();
        identityMessage = "Identity documents were submitted to the configured verification provider.";
      } catch (providerError) {
        user.idVerificationStatus = "pending_review";
        user.idRetryAllowed = true;
        await user.save();
        console.error("[Auth.Register] Identity provider submission failed", {
          errorName: providerError instanceof Error ? providerError.name : "Error",
        });
        identityMessage = "Your account was created. Identity verification is pending; you can retry or wait for review.";
      }
    }
    return res.status(201).json({
      token: createJwtToken(user._id.toString()),
      user: sanitizeUser(user),
      message: `Account created. ${identityMessage}`,
    });
  } catch (err: unknown) {
    if (createdUserId) {
      let persistedUser;
      try {
        persistedUser = await UserModel.findById(createdUserId);
      } catch (lookupError) {
        console.error("[Auth.Register] Account persistence could not be verified", {
          errorName: lookupError instanceof Error ? lookupError.name : "Error",
        });
        return res.status(500).json({
          error: "Account processing is incomplete. Contact support before trying to register again.",
        });
      }
      if (persistedUser) {
        if (
          !registrationProofConsumptionAttempted &&
          normalizedPhone &&
          providedRegistrationProof
        ) {
          registrationProofConsumptionAttempted = true;
          await consumeRegistrationProofAfterSave(
            normalizedPhone,
            providedRegistrationProof
          );
        }
        return res.status(201).json({
          token: createJwtToken(persistedUser._id.toString()),
          user: sanitizeUser(persistedUser),
          message: "Account created. Identity review is pending and can be retried.",
        });
      }
    }
    await cleanupRegistrationDocuments(savedDocumentKeys);
    if (
      typeof err === "object" &&
      err !== null &&
      "code" in err &&
      err.code === 11000
    ) {
      return res.status(409).json({ error: "Phone number or email already registered." });
    }
    if (err instanceof IdImageValidationError) {
      return res.status(400).json({ error: err.message });
    }
    if (err instanceof IdDocumentStorageUnavailableError) {
      return res.status(503).json({
        error: "Secure ID document storage is unavailable. ID submission is temporarily disabled.",
      });
    }
    console.error("[Auth.Register] Registration failed", {
      errorName: err instanceof Error ? err.name : "Error",
    });
    return res.status(500).json({ error: "Internal server error during registration" });
  }
});

router.get("/verification-status", requireAuth, async (req: AuthRequest, res) => {
  const user = await UserModel.findById(req.user._id).select(
    "+idFrontDocumentId +idBackDocumentId +idFrontImage +idBackImage"
  );
  if (!user) return res.status(404).json({ error: "User not found" });
  const hasDocuments = Boolean(
    user.idFrontDocumentId || user.idBackDocumentId || user.idFrontImage || user.idBackImage
  );
  const status = user.isIdVerified
    ? "verified"
    : user.idVerificationStatus === "not_submitted" && hasDocuments
      ? "pending_review"
      : user.idVerificationStatus || (hasDocuments ? "pending_review" : "not_submitted");
  return res.json({
    status,
    submittedAt: user.idSubmittedAt || null,
    nameConsistent: user.idNameConsistent ?? null,
    retryAllowed: Boolean(user.idRetryAllowed),
    latestReasonCode: user.latestReasonCode || null,
    latestReasonNote: user.latestReasonNote || null,
  });
});

router.put("/id-documents", requireAuth, retryRateLimit, parseIdUpload, async (req: AuthRequest, res) => {
  const savedDocumentKeys: string[] = [];
  let replacementDocumentsPersisted = false;
  try {
    const user = await UserModel.findById(req.user._id).select(
      "+idProviderApplicantId +idFrontDocumentId +idBackDocumentId"
    );
    if (!user) return res.status(404).json({ error: "User not found" });
    if (!canResubmitIdDocuments(user.idVerificationStatus, Boolean(user.idRetryAllowed))) {
      return res.status(409).json({ error: "ID documents cannot be resubmitted in the current verification status." });
    }
    if (req.body.idConsent !== "true") {
      return res.status(400).json({ error: "Consent is required to submit ID documents for review." });
    }

    const { frontBuffer, backBuffer } = await normalizeIdDocuments(
      req,
      user.idType
    );
    const idNameConsistent = await checkNameConsistency(
      [frontBuffer, ...(backBuffer ? [backBuffer] : [])],
      user.name
    );
    const frontDocumentId = await savePrivateIdImage(frontBuffer);
    savedDocumentKeys.push(frontDocumentId);
    const backDocumentId = backBuffer
      ? await savePrivateIdImage(backBuffer)
      : undefined;
    if (backDocumentId) savedDocumentKeys.push(backDocumentId);

    const oldDocumentIds = [user.idFrontDocumentId, user.idBackDocumentId];
    user.idFrontDocumentId = frontDocumentId;
    user.idBackDocumentId = backDocumentId;
    user.idVerificationStatus = "pending_review";
    user.isIdVerified = false;
    user.latestReasonCode = undefined;
    user.latestReasonNote = undefined;
    user.idNameConsistent = idNameConsistent;
    user.idSubmittedAt = new Date();
    user.idConsentAt = user.idSubmittedAt;
    user.idConsentVersion = "id-processing-v1";
    user.idRetryAllowed = Boolean(getSumsubSettings());
    user.idDocumentsExpiresAt = new Date(Date.now() + ID_DOCUMENT_RETENTION_DAYS * 24 * 60 * 60 * 1000);
    await user.save();
    replacementDocumentsPersisted = true;

    const sumsubSettings = getSumsubSettings();
    let message = "Your new ID photos were submitted for review.";
    if (sumsubSettings) {
      try {
        const applicantId = await submitSumsubVerification(sumsubSettings, {
          externalUserId: user._id.toString(),
          name: user.name,
          phone: user.phone,
          idType: user.idType || "Other",
          front: frontBuffer,
          ...(backBuffer ? { back: backBuffer } : {}),
          applicantId: user.idProviderApplicantId,
          onApplicantId: async id => {
            user.idProviderApplicantId = id;
            await user.save();
          },
        });
        user.idProviderApplicantId = applicantId;
        user.idVerificationStatus = "pending";
        message = "Your new ID photos were sent to the verification provider.";
      } catch (providerError) {
        user.idVerificationStatus = "pending_review";
        user.idRetryAllowed = true;
        console.error("[Auth.IDRetry] Identity provider submission failed", {
          errorName: providerError instanceof Error ? providerError.name : "Error",
        });
        message = "Your photos were saved securely, but provider submission needs a retry or manual review.";
      }
    }
    await user.save();
    await Promise.all(oldDocumentIds.map(deletePrivateIdImage));
    return res.json({
      status: user.idVerificationStatus,
      message,
    });
  } catch (err) {
    if (replacementDocumentsPersisted) {
      try {
        req.user.idVerificationStatus = "pending_review";
        req.user.isIdVerified = false;
        req.user.idRetryAllowed = Boolean(getSumsubSettings());
        await req.user.save();
      } catch {
        // Keep persisted replacement files even if state recovery needs later attention.
      }
      console.error("[Auth.IDRetry] Follow-up processing failed", {
        errorName: err instanceof Error ? err.name : "Error",
      });
      return res.status(202).json({
        status: "pending_review",
        retryAllowed: Boolean(getSumsubSettings()),
        message: "Your new photos were saved securely. Verification is pending and can be retried.",
      });
    }
    await Promise.all(savedDocumentKeys.map(deletePrivateIdImage)).catch(() => undefined);
    if (err instanceof IdImageValidationError) {
      return res.status(400).json({ error: err.message });
    }
    if (err instanceof IdDocumentStorageUnavailableError) {
      return res.status(503).json({
        error: "Private ID document storage is unavailable. ID resubmission is temporarily disabled.",
      });
    }
    console.error("[Auth.IDRetry] ID resubmission failed", {
      errorName: err instanceof Error ? err.name : "Error",
    });
    return res.status(500).json({ error: "Could not resubmit ID documents." });
  }
});

router.get("/profile", requireAuth, async (req: AuthRequest, res) => {
  const user = req.user;
  return res.json(sanitizeUser(user));
});

router.put("/profile", requireAuth, async (req: AuthRequest, res) => {
  const user = req.user;
  const updateData: any = pickUserEditableProfileFields(req.body);

  if (updateData.email !== undefined) {
    if (updateData.email) {
      const normalizedEmail = String(updateData.email).toLowerCase().trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
        return res.status(400).json({ error: "Please enter a valid email address" });
      }
      const existingEmail = await UserModel.findOne({ email: normalizedEmail });
      if (existingEmail && existingEmail._id.toString() !== user._id.toString()) {
        return res.status(400).json({ error: "Email is already registered" });
      }
      updateData.email = normalizedEmail;
    } else {
      updateData.email = undefined;
    }
  }

  if (updateData.phone !== undefined) {
    const normalizedPhone = String(updateData.phone).trim();
    if (!/^09\d{9}$/.test(normalizedPhone)) {
      return res.status(400).json({ error: "Phone number must start with 09 and contain 11 digits" });
    }
    const existingPhone = await UserModel.findOne({ phone: normalizedPhone });
    if (existingPhone && existingPhone._id.toString() !== user._id.toString()) {
      return res.status(400).json({ error: "Phone number already registered." });
    }
    updateData.phone = normalizedPhone;
  }

  const updatedUser = await UserModel.findByIdAndUpdate(user._id, updateData, {
    new: true,
    runValidators: true,
  }).select("-password");

  if (!updatedUser) {
    return res.status(404).json({ error: "User not found" });
  }
  return res.json(sanitizeUser(updatedUser));
});

router.put("/change-password", requireAuth, async (req: AuthRequest, res) => {
  const { currentPassword, newPassword } = req.body;

  if (!currentPassword || !newPassword) {
    return res.status(400).json({ error: "Current and new passwords are required" });
  }

  if (newPassword.length < 6) {
    return res.status(400).json({ error: "New password must be at least 6 characters" });
  }

  const user = req.user;

  // Verify current password
  const isPasswordValid = await bcrypt.compare(currentPassword, user.password);
  if (!isPasswordValid) {
    return res.status(401).json({ error: "Current password is incorrect" });
  }

  // Hash new password
  const hashedPassword = await bcrypt.hash(newPassword, 10);

  // Update password
  const updatedUser = await UserModel.findByIdAndUpdate(user._id, { password: hashedPassword }, { new: true }).select("-password");

  if (!updatedUser) {
    return res.status(404).json({ error: "User not found" });
  }

  return res.json({ message: "Password changed successfully", user: sanitizeUser(updatedUser) });
});

export default router;
