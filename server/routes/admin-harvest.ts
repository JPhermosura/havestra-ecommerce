import { Router } from "express";
import { ProductModel } from "../models/Product.js";
import { ReservationModel } from "../models/Reservation.js";
import { UserModel } from "../models/User.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { escapeRegex } from "../utils/escapeRegex.js";

const router = Router();
const reservationStatuses = new Set([
  "pending",
  "accepted",
  "rejected",
  "cancelled",
]);
const harvestAvailabilities = new Set([
  "available",
  "pre-order",
  "out-of-season",
]);

function getListParams(query: Record<string, unknown>) {
  const page = query.page === undefined ? 1 : Number(query.page);
  const limit = query.limit === undefined ? 20 : Number(query.limit);
  const search = query.search === undefined ? "" : query.search;
  if (
    !Number.isInteger(page) ||
    page < 1 ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 50 ||
    typeof search !== "string" ||
    search.trim().length > 100
  ) {
    return null;
  }
  return { page, limit, search: search.trim() };
}

function safePerson(person: { name?: string; phone?: string } | null) {
  return person
    ? { name: person.name || "", phone: person.phone || "" }
    : null;
}

router.get(
  "/products",
  requireAuth,
  requireRole("admin"),
  async (req, res) => {
    try {
      const params = getListParams(req.query);
      const availability =
        req.query.availability === undefined
          ? "all"
          : req.query.availability;
      if (
        !params ||
        (availability !== "all" &&
          (typeof availability !== "string" ||
            !harvestAvailabilities.has(availability)))
      ) {
        return res.status(400).json({ error: "Invalid harvest filters." });
      }

      const conditions: Record<string, unknown>[] = [
        {
          $or: [
            { availability: { $in: ["pre-order", "out-of-season"] } },
            { harvestDate: { $exists: true, $nin: ["", null] } },
          ],
        },
      ];
      if (availability !== "all") {
        conditions.push({ availability });
      }
      if (params.search) {
        const safeSearch = escapeRegex(params.search);
        conditions.push({
          $or: [
            { name: { $regex: safeSearch, $options: "i" } },
            { title: { $regex: safeSearch, $options: "i" } },
            { season: { $regex: safeSearch, $options: "i" } },
          ],
        });
      }
      const filter = { $and: conditions };
      const [total, products] = await Promise.all([
        ProductModel.countDocuments(filter),
        ProductModel.find(filter)
          .select(
            "name title category availability harvestDate stock reservedQuantity sellerId farmerId createdAt updatedAt"
          )
          .populate("sellerId", "name phone")
          .populate("farmerId", "name phone")
          .sort({ harvestDate: 1, createdAt: -1 })
          .skip((params.page - 1) * params.limit)
          .limit(params.limit)
          .lean(),
      ]);

      return res.json({
        products: products.map(product => ({
          id: String(product._id),
          name: product.name || product.title,
          category: product.category,
          availability: product.availability,
          harvestDate: product.harvestDate || null,
          stock: product.stock,
          reservedQuantity: product.reservedQuantity || 0,
          seller: safePerson(product.sellerId || product.farmerId),
          createdAt: product.createdAt ?? null,
          updatedAt: product.updatedAt ?? null,
        })),
        total,
        page: params.page,
        pages: Math.ceil(total / params.limit),
      });
    } catch (error) {
      console.error("[Admin.Harvest] Failed to list harvest products", {
        errorName: error instanceof Error ? error.name : "Error",
      });
      return res.status(500).json({ error: "Failed to load harvest products." });
    }
  }
);

router.get(
  "/reservations",
  requireAuth,
  requireRole("admin"),
  async (req, res) => {
    try {
      const params = getListParams(req.query);
      const status = req.query.status === undefined ? "all" : req.query.status;
      if (
        !params ||
        (status !== "all" &&
          (typeof status !== "string" || !reservationStatuses.has(status)))
      ) {
        return res.status(400).json({ error: "Invalid reservation filters." });
      }

      const filter: Record<string, unknown> = {};
      if (status !== "all") {
        filter.status = status;
      }
      if (params.search) {
        const safeSearch = escapeRegex(params.search);
        const [matchingUsers, matchingProducts] = await Promise.all([
          UserModel.find({
            role: { $in: ["buyer", "seller"] },
            $or: [
              { name: { $regex: safeSearch, $options: "i" } },
              { phone: { $regex: safeSearch, $options: "i" } },
            ],
          })
            .select("_id")
            .limit(100)
            .lean(),
          ProductModel.find({
            $or: [
              { name: { $regex: safeSearch, $options: "i" } },
              { title: { $regex: safeSearch, $options: "i" } },
            ],
          })
            .select("_id")
            .limit(100)
            .lean(),
        ]);
        filter.$or = [
          { buyerId: { $in: matchingUsers.map(user => user._id) } },
          { sellerId: { $in: matchingUsers.map(user => user._id) } },
          { productId: { $in: matchingProducts.map(product => product._id) } },
        ];
      }

      const [total, reservations] = await Promise.all([
        ReservationModel.countDocuments(filter),
        ReservationModel.find(filter)
          .populate("buyerId", "name phone")
          .populate("sellerId", "name phone")
          .populate("productId", "name title availability harvestDate")
          .sort({ createdAt: -1 })
          .skip((params.page - 1) * params.limit)
          .limit(params.limit)
          .lean(),
      ]);

      return res.json({
        reservations: reservations.map(reservation => ({
          id: String(reservation._id),
          status: reservation.status,
          quantity: reservation.quantity,
          expectedHarvestDate: reservation.expectedHarvestDate,
          buyer: safePerson(reservation.buyerId),
          seller: safePerson(reservation.sellerId),
          product: reservation.productId
            ? {
                name:
                  reservation.productId.name || reservation.productId.title,
                availability: reservation.productId.availability,
                harvestDate: reservation.productId.harvestDate || null,
              }
            : null,
          createdAt: reservation.createdAt ?? null,
          updatedAt: reservation.updatedAt ?? null,
        })),
        total,
        page: params.page,
        pages: Math.ceil(total / params.limit),
      });
    } catch (error) {
      console.error("[Admin.Harvest] Failed to list reservations", {
        errorName: error instanceof Error ? error.name : "Error",
      });
      return res.status(500).json({ error: "Failed to load reservations." });
    }
  }
);

export default router;
