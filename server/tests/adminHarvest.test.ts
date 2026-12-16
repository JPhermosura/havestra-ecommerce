import express from "express";
import jwt from "jsonwebtoken";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProductModel } from "../models/Product.js";
import { ReservationModel } from "../models/Reservation.js";
import { UserModel } from "../models/User.js";
import adminHarvestRouter from "../routes/admin-harvest.js";
import { getJwtSecret } from "../utils/jwtSecret.js";

const adminId = "64b000000000000000000001";
const buyerId = "64b000000000000000000002";
const productId = "64b000000000000000000003";
const reservationId = "64b000000000000000000004";
const jwtSecret = process.env.JWT_SECRET || getJwtSecret();

function createApp(role: "admin" | "buyer" = "admin") {
  const app = express();
  app.use("/api/admin/harvest", adminHarvestRouter);
  vi.spyOn(UserModel, "findById").mockReturnValue({
    select: vi.fn().mockResolvedValue({ _id: adminId, role }),
  } as never);
  return app;
}

function authHeader() {
  return {
    Authorization: `Bearer ${jwt.sign({ userId: adminId }, jwtSecret)}`,
  };
}

function mockQuery(result: unknown[] = []) {
  const query: Record<string, any> = {};
  for (const method of ["select", "populate", "sort", "skip", "limit"]) {
    query[method] = vi.fn(() => query);
  }
  query.lean = vi.fn().mockResolvedValue(result);
  return query;
}

afterEach(() => vi.restoreAllMocks());

describe("Admin harvest and reservation monitoring", () => {
  it("returns harvest products using only safe seller fields", async () => {
    vi.spyOn(ProductModel, "countDocuments").mockResolvedValue(1);
    const productQuery = mockQuery([
      {
        _id: productId,
        name: "Mango",
        category: "Fruits",
        availability: "pre-order",
        harvestDate: "2099-12-31",
        stock: 20,
        reservedQuantity: 3,
        sellerId: {
          name: "Seller",
          phone: "09123456789",
          password: "must-not-appear",
        },
        idDocument: "must-not-appear",
      },
    ]);
    const findProducts = vi
      .spyOn(ProductModel, "find")
      .mockReturnValue(productQuery as never);

    const response = await request(createApp())
      .get("/api/admin/harvest/products?search=Mango&availability=pre-order")
      .set(authHeader());

    expect(response.status).toBe(200);
    expect(response.body.products[0]).toEqual({
      id: productId,
      name: "Mango",
      category: "Fruits",
      availability: "pre-order",
      harvestDate: "2099-12-31",
      stock: 20,
      reservedQuantity: 3,
      seller: { name: "Seller", phone: "09123456789" },
      createdAt: null,
      updatedAt: null,
    });
    expect(JSON.stringify(response.body)).not.toContain("must-not-appear");
    expect(findProducts).toHaveBeenCalledWith({
      $and: [
        {
          $or: [
            { availability: { $in: ["pre-order", "out-of-season"] } },
            { harvestDate: { $exists: true, $nin: ["", null] } },
          ],
        },
        { availability: "pre-order" },
        {
          $or: [
            { name: { $regex: "Mango", $options: "i" } },
            { title: { $regex: "Mango", $options: "i" } },
            { season: { $regex: "Mango", $options: "i" } },
          ],
        },
      ],
    });
  });

  it("filters reservations by status and searches Buyer, Seller, and product records", async () => {
    const userQuery = mockQuery([{ _id: buyerId }]);
    vi.spyOn(UserModel, "find").mockReturnValue(userQuery as never);
    const productSearchQuery = mockQuery([{ _id: productId }]);
    const reservationQuery = mockQuery([
      {
        _id: reservationId,
        status: "pending",
        quantity: 2,
        expectedHarvestDate: "2099-12-31",
        buyerId: {
          name: "Buyer",
          phone: "09123456780",
          password: "must-not-appear",
        },
        sellerId: { name: "Seller", phone: "09123456789" },
        productId: {
          name: "Mango",
          availability: "pre-order",
          harvestDate: "2099-12-31",
          secret: "must-not-appear",
        },
        createdAt: new Date("2026-01-02T00:00:00.000Z"),
      },
    ]);
    vi.spyOn(ProductModel, "find").mockReturnValue(
      productSearchQuery as never
    );
    vi.spyOn(ReservationModel, "countDocuments").mockResolvedValue(1);
    const findReservations = vi
      .spyOn(ReservationModel, "find")
      .mockReturnValue(reservationQuery as never);

    const response = await request(createApp())
      .get("/api/admin/harvest/reservations?search=Sam&status=pending")
      .set(authHeader());

    expect(response.status).toBe(200);
    expect(response.body.reservations[0]).toMatchObject({
      id: reservationId,
      status: "pending",
      quantity: 2,
      buyer: { name: "Buyer", phone: "09123456780" },
      seller: { name: "Seller", phone: "09123456789" },
      product: {
        name: "Mango",
        availability: "pre-order",
        harvestDate: "2099-12-31",
      },
    });
    expect(JSON.stringify(response.body)).not.toContain("must-not-appear");
    expect(findReservations).toHaveBeenCalledWith({
      status: "pending",
      $or: [
        { buyerId: { $in: [buyerId] } },
        { sellerId: { $in: [buyerId] } },
        { productId: { $in: [productId] } },
      ],
    });
  });

  it("does not allow non-admin users to access the records", async () => {
    const findReservations = vi.spyOn(ReservationModel, "find");
    const response = await request(createApp("buyer"))
      .get("/api/admin/harvest/reservations")
      .set(authHeader());

    expect(response.status).toBe(403);
    expect(findReservations).not.toHaveBeenCalled();
  });
});
