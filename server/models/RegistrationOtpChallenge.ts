import mongoose from "mongoose";

const RegistrationOtpChallengeSchema = new mongoose.Schema(
  {
    phone: { type: String, required: true, unique: true, index: true },
    otpHash: { type: String, select: false },
    otpExpiresAt: { type: Date },
    attempts: { type: Number, required: true, default: 0 },
    resendAvailableAt: { type: Date, required: true },
    registrationProofHash: { type: String, select: false },
    registrationProofExpiresAt: { type: Date, select: false },
    expiresAt: { type: Date, required: true, index: { expires: 0 } },
  },
  { timestamps: true }
);

export const RegistrationOtpChallengeModel =
  mongoose.models.RegistrationOtpChallenge ||
  mongoose.model("RegistrationOtpChallenge", RegistrationOtpChallengeSchema);
