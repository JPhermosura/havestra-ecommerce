import { Router } from "express";
import mongoose from "mongoose";
import { ProductModel } from "../models/Product.js";
import { ReservationModel } from "../models/Reservation.js";
import {
  requireAuth,
  requireRole,
  requireApprovedSeller,
  AuthRequest,
} from "../middleware/auth.js";

const router = Router();

function isValidHarvestDate(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const parsed = new Date(`${value}T00:00:00Z`);
  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== value
  ) {
    return false;
  }
  const today = new Date();
  const todayIso = new Date(
    Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())
  )
    .toISOString()
    .slice(0, 10);
  return value >= todayIso;
}

router.post(
  "/",
  requireAuth,
  requireRole("buyer"),
  async (req: AuthRequest, res) => {
    const productId = String(req.body?.productId || "");
    const quantity = Number(req.body?.quantity);

    if (!mongoose.Types.ObjectId.isValid(productId)) {
      return res.status(400).json({ error: "A valid product ID is required." });
    }
    if (!Number.isSafeInteger(quantity) || quantity <= 0) {
      return res
        .status(400)
        .json({ error: "Quantity must be a positive whole number." });
    }

    const product = await ProductModel.findById(productId);
    if (!product) {
      return res.status(404).json({ error: "Product not found." });
    }
    if (
      product.isActive === false ||
      product.status === "inactive" ||
      product.approvalStatus === "pending" ||
      product.approvalStatus === "rejected"
    ) {
      return res
        .status(409)
        .json({ error: "This product is not available for reservation." });
    }
    if (product.availability !== "pre-order") {
      return res
        .status(409)
        .json({ error: "This product is not available for pre-order." });
    }
    if (!isValidHarvestDate(product.harvestDate)) {
      return res
        .status(409)
        .json({ error: "This pre-order has no valid expected harvest date." });
    }

    const existing = await ReservationModel.findOne({
      buyerId: req.user._id,
      productId: product._id,
      status: { $in: ["pending", "accepted"] },
    });
    if (existing) {
      return res.status(409).json({
        error: "You already have an active reservation for this product.",
      });
    }

    const updatedProduct = await ProductModel.findOneAndUpdate(
      {
        _id: product._id,
        availability: "pre-order",
        isActive: { $ne: false },
        status: { $ne: "inactive" },
        approvalStatus: { $nin: ["pending", "rejected"] },
        $expr: {
          $lte: [
            { $add: [{ $ifNull: ["$reservedQuantity", 0] }, quantity] },
            { $ifNull: ["$stock", 0] },
          ],
        },
      },
      { $inc: { reservedQuantity: quantity } },
      { new: true }
    );
    if (!updatedProduct) {
      return res.status(409).json({
        error: "The requested reservation quantity is not available.",
      });
    }

    try {
      const reservation = await ReservationModel.create({
        buyerId: req.user._id,
        sellerId: product.sellerId || product.farmerId,
        productId: product._id,
        quantity,
        expectedHarvestDate: product.harvestDate,
        status: "pending",
      });
      return res.status(201).json(reservation);
    } catch (error) {
      await ProductModel.updateOne(
        { _id: product._id },
        { $inc: { reservedQuantity: -quantity } }
      );
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        (error as { code?: unknown }).code === 11000
      ) {
        return res.status(409).json({
          error: "You already have an active reservation for this product.",
        });
      }
      throw error;
    }
  }
);

router.get(
  "/buyer",
  requireAuth,
  requireRole("buyer"),
  async (req: AuthRequest, res) => {
    const reservations = await ReservationModel.find({ buyerId: req.user._id })
      .populate("productId", "name title image harvestDate availability")
      .populate("sellerId", "name")
      .sort({ createdAt: -1 });
    return res.json({ reservations });
  }
);

router.get(
  "/seller/:sellerId",
  requireAuth,
  requireRole("seller"),
  async (req: AuthRequest, res) => {
    if (req.user._id.toString() !== req.params.sellerId) {
      return res
        .status(403)
        .json({ error: "Unauthorized to view these reservations." });
    }
    const reservations = await ReservationModel.find({ sellerId: req.user._id })
      .populate("productId", "name title image harvestDate availability")
      .populate("buyerId", "name phone")
      .sort({ createdAt: -1 });
    return res.json({ reservations });
  }
);

router.patch(
  "/buyer/:id/cancel",
  requireAuth,
  requireRole("buyer"),
  async (req: AuthRequest, res) => {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ error: "Invalid reservation ID." });
    }

    const reservation = await ReservationModel.findOneAndUpdate(
      {
        _id: req.params.id,
        buyerId: req.user._id,
        status: "pending",
      },
      { $set: { status: "cancelled" } },
      { new: true }
    );
    if (!reservation) {
      const existing = await ReservationModel.findById(req.params.id);
      if (!existing) {
        return res.status(404).json({ error: "Reservation not found." });
      }
      if (existing.buyerId.toString() !== req.user._id.toString()) {
        return res
          .status(403)
          .json({ error: "Unauthorized to cancel this reservation." });
      }
      return res.status(409).json({
        error: "Only pending reservations can be cancelled.",
      });
    }

    await ProductModel.updateOne(
      { _id: reservation.productId },
      { $inc: { reservedQuantity: -reservation.quantity } }
    );
    return res.json(reservation);
  }
);

router.patch(
  "/:id/status",
  requireAuth,
  requireApprovedSeller,
  async (req: AuthRequest, res) => {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ error: "Invalid reservation ID." });
    }
    const status = String(req.body?.status || "").toLowerCase();
    if (status !== "accepted" && status !== "rejected") {
      return res
        .status(400)
        .json({ error: "Status must be accepted or rejected." });
    }

    const reservation = await ReservationModel.findOneAndUpdate(
      {
        _id: req.params.id,
        sellerId: req.user._id,
        status: "pending",
      },
      { $set: { status } },
      { new: true }
    );
    if (!reservation) {
      const existing = await ReservationModel.findById(req.params.id);
      if (!existing) {
        return res.status(404).json({ error: "Reservation not found." });
      }
      if (existing.sellerId.toString() !== req.user._id.toString()) {
        return res
          .status(403)
          .json({ error: "Unauthorized to manage this reservation." });
      }
      return res.status(409).json({
        error: "Only pending reservations can be updated.",
      });
    }

    if (status === "rejected") {
      await ProductModel.updateOne(
        { _id: reservation.productId },
        { $inc: { reservedQuantity: -reservation.quantity } }
      );
    }

    return res.json(reservation);
  }
);

export default router;
