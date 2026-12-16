import mongoose, { Schema, model } from "mongoose";

const ProductViewSchema = new Schema(
  {
    buyerId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    productId: {
      type: Schema.Types.ObjectId,
      ref: "Product",
      required: true,
    },
    viewedAt: { type: Date, required: true, default: Date.now },
  },
  { versionKey: false }
);

ProductViewSchema.index({ buyerId: 1, productId: 1 }, { unique: true });
ProductViewSchema.index(
  { viewedAt: 1 },
  { expireAfterSeconds: 30 * 24 * 60 * 60 }
);

export const ProductViewModel =
  mongoose.models.ProductView ||
  model("ProductView", ProductViewSchema);
