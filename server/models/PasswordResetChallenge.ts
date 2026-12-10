import mongoose from "mongoose";

const PasswordResetChallengeSchema = new mongoose.Schema(
  {
    phoneKey: { type: String, required: true, unique: true, index: true },
    otpHash: { type: String, select: false },
    otpExpiresAt: { type: Date },
    attempts: { type: Number, required: true, default: 0 },
    resendAvailableAt: { type: Date, required: true },
    requestCount: { type: Number, required: true, default: 0 },
    requestWindowStartedAt: { type: Date },
    resetProofHash: { type: String, select: false },
    resetProofExpiresAt: { type: Date, select: false },
    expiresAt: { type: Date, required: true, index: { expires: 0 } },
  },
  { timestamps: true }
);

export const PasswordResetChallengeModel =
  mongoose.models.PasswordResetChallenge ||
  mongoose.model("PasswordResetChallenge", PasswordResetChallengeSchema);
