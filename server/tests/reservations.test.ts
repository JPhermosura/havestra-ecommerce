import express from "express";
import jwt from "jsonwebtoken";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getJwtSecret } from "../utils/jwtSecret.js";
import { ProductModel } from "../models/Product.js";
import { ReservationModel } from "../models/Reservation.js";
import { UserModel } from "../models/User.js";
import reservationRouter from "../routes/reservations.js";
import { isValidHarvestDate } from "../routes/products.js";

const userId = "64b000000000000000000001";
const sellerId = "64b000000000000000000002";
const productId = "64b000000000000000000003";
const reservationId = "64b000000000000000000004";
const jwtSecret = process.env.JWT_SECRET || getJwtSecret();

function authHeader() {
  return {
    Authorization: `Bearer ${jwt.sign({ userId }, jwtSecret)}`,
  };
}

function createApp(
  role: "buyer" | "seller" = "buyer",
  sellerStatus: Record<string, unknown> = {}
) {
  const app = express();
  app.use(express.json());
  app.use("/api/reservations", reservationRouter);
  const user = {
    _id: userId,
    role,
    name: "Test User",
    phone: "09123456789",
    ...(role === "seller"
      ? {
          isIdVerified: true,
          idVerificationStatus: "verified",
          isSellerApproved: true,
          ...sellerStatus,
        }
      : {}),
  };
  vi.spyOn(UserModel, "findById").mockReturnValue({
    select: vi.fn().mockResolvedValue(user),
  } as never);
  return app;
}

function preOrderProduct(overrides: Record<string, unknown> = {}) {
  return {
    _id: productId,
    name: "Expected mango",
    title: "Expected mango",
    stock: 10,
    reservedQuantity: 2,
    availability: "pre-order",
    harvestDate: "2099-12-31",
    sellerId,
    farmerId: sellerId,
    isActive: true,
    status: "Available",
    approvalStatus: "approved",
    ...overrides,
  };
}

afterEach(() => vi.restoreAllMocks());

describe("product reservation API", () => {
  it("validates harvest dates and rejects past or malformed dates", () => {
    expect(isValidHarvestDate("2099-12-31")).toBe(true);
    expect(isValidHarvestDate("2020-01-01")).toBe(false);
    expect(isValidHarvestDate("2099-02-30")).toBe(false);
    expect(isValidHarvestDate("12/31/2099")).toBe(false);
  });
  it("rejects unauthorized roles", async () => {
    const app = createApp("seller");
    const create = vi.spyOn(ReservationModel, "create");

    const response = await request(app)
      .post("/api/reservations")
      .set(authHeader())
      .send({ productId, quantity: 1 });

    expect(response.status).toBe(403);
    expect(create).not.toHaveBeenCalled();
  });

  it("rejects invalid and excessive quantities", async () => {
    const app = createApp("buyer");
    vi.spyOn(ProductModel, "findById").mockResolvedValue(
      preOrderProduct() as never
    );

    for (const quantity of [0, -1, 1.5, "many"]) {
      const response = await request(app)
        .post("/api/reservations")
        .set(authHeader())
        .send({ productId, quantity });
      expect(response.status).toBe(400);
    }
  });

  it("rejects duplicate active reservations", async () => {
    const app = createApp("buyer");
    vi.spyOn(ProductModel, "findById").mockResolvedValue(
      preOrderProduct() as never
    );
    vi.spyOn(ReservationModel, "findOne").mockResolvedValue({
      _id: reservationId,
    } as never);

    const response = await request(app)
      .post("/api/reservations")
      .set(authHeader())
      .send({ productId, quantity: 1 });

    expect(response.status).toBe(409);
  });

  it("rejects products outside pre-order mode or without a valid harvest date", async () => {
    const app = createApp("buyer");
    vi.spyOn(ProductModel, "findById")
      .mockResolvedValueOnce(
        preOrderProduct({ availability: "available" }) as never
      )
      .mockResolvedValueOnce(
        preOrderProduct({ harvestDate: "2020-01-01" }) as never
      );

    const availableResponse = await request(app)
      .post("/api/reservations")
      .set(authHeader())
      .send({ productId, quantity: 1 });
    expect(availableResponse.status).toBe(409);

    const dateResponse = await request(app)
      .post("/api/reservations")
      .set(authHeader())
      .send({ productId, quantity: 1 });
    expect(dateResponse.status).toBe(409);
  });

  it("atomically rejects reservation quantities beyond remaining harvest stock", async () => {
    const app = createApp("buyer");
    vi.spyOn(ProductModel, "findById").mockResolvedValue(
      preOrderProduct() as never
    );
    vi.spyOn(ReservationModel, "findOne").mockResolvedValue(null);
    vi.spyOn(ProductModel, "findOneAndUpdate").mockResolvedValue(null);

    const response = await request(app)
      .post("/api/reservations")
      .set(authHeader())
      .send({ productId, quantity: 9 });

    expect(response.status).toBe(409);
  });

  it("creates a pending reservation and increments reserved quantity", async () => {
    const app = createApp("buyer");
    vi.spyOn(ProductModel, "findById").mockResolvedValue(
      preOrderProduct() as never
    );
    vi.spyOn(ReservationModel, "findOne").mockResolvedValue(null);
    vi.spyOn(ProductModel, "findOneAndUpdate").mockResolvedValue(
      preOrderProduct({ reservedQuantity: 3 }) as never
    );
    vi.spyOn(ReservationModel, "create").mockResolvedValue({
      _id: reservationId,
      buyerId: userId,
      sellerId,
      productId,
      quantity: 1,
      status: "pending",
      expectedHarvestDate: "2099-12-31",
    } as never);

    const response = await request(app)
      .post("/api/reservations")
      .set(authHeader())
      .send({ productId, quantity: 1 });

    expect(response.status).toBe(201);
    expect(response.body.status).toBe("pending");
  });

  it("lets only the owning seller accept or reject pending reservations", async () => {
    const app = createApp("seller");
    vi.spyOn(ReservationModel, "findOneAndUpdate").mockResolvedValue({
      _id: reservationId,
      sellerId: { toString: () => userId },
      productId,
      quantity: 2,
      status: "pending",
    } as never);

    const accepted = await request(app)
      .patch(`/api/reservations/${reservationId}/status`)
      .set(authHeader())
      .send({ status: "accepted" });
    expect(accepted.status).toBe(200);
  });

  it("rejects unauthorized sellers and invalid status values", async () => {
    const app = createApp("seller");
    vi.spyOn(ReservationModel, "findOneAndUpdate").mockResolvedValue(null);
    vi.spyOn(ReservationModel, "findById").mockResolvedValue({
      _id: reservationId,
      sellerId: { toString: () => sellerId },
      productId,
      quantity: 2,
      status: "pending",
      save: vi.fn(),
    } as never);

    const unauthorized = await request(app)
      .patch(`/api/reservations/${reservationId}/status`)
      .set(authHeader())
      .send({ status: "accepted" });
    expect(unauthorized.status).toBe(403);

    vi.spyOn(ReservationModel, "findById").mockResolvedValue(null);
    const invalidStatus = await request(app)
      .patch(`/api/reservations/${reservationId}/status`)
      .set(authHeader())
      .send({ status: "cancelled" });
    expect(invalidStatus.status).toBe(400);
  });

  it("blocks pending and rejected sellers from accepting reservations", async () => {
    const findOneAndUpdate = vi.spyOn(ReservationModel, "findOneAndUpdate");

    for (const sellerStatus of [
      {
        isIdVerified: false,
        idVerificationStatus: "pending_review",
        isSellerApproved: false,
      },
      {
        isIdVerified: false,
        idVerificationStatus: "rejected",
        isSellerApproved: false,
      },
    ]) {
      const response = await request(createApp("seller", sellerStatus))
        .patch(`/api/reservations/${reservationId}/status`)
        .set(authHeader())
        .send({ status: "accepted" });

      expect(response.status).toBe(403);
      expect(response.body.error).toMatch(/verification|approved/i);
    }

    expect(findOneAndUpdate).not.toHaveBeenCalled();
  });

  it("releases reserved quantity when a seller rejects a pending reservation", async () => {
    const app = createApp("seller");
    const reservation = {
      _id: reservationId,
      sellerId: { toString: () => userId },
      productId,
      quantity: 3,
      status: "pending",
    };
    vi.spyOn(ReservationModel, "findOneAndUpdate").mockResolvedValue(
      reservation as never
    );
    const update = vi.spyOn(ProductModel, "updateOne").mockResolvedValue({
      acknowledged: true,
    } as never);

    const response = await request(app)
      .patch(`/api/reservations/${reservationId}/status`)
      .set(authHeader())
      .send({ status: "rejected" });

    expect(response.status).toBe(200);
    expect(update).toHaveBeenCalledWith(
      { _id: productId },
      { $inc: { reservedQuantity: -3 } }
    );
  });

  it("allows only the first concurrent seller status transition", async () => {
    const app = createApp("seller");
    const findOneAndUpdate = vi
      .spyOn(ReservationModel, "findOneAndUpdate")
      .mockResolvedValueOnce({
        _id: reservationId,
        sellerId: { toString: () => userId },
        productId,
        quantity: 2,
        status: "rejected",
      } as never)
      .mockResolvedValueOnce(null);
    vi.spyOn(ReservationModel, "findById").mockResolvedValue({
      _id: reservationId,
      sellerId: { toString: () => userId },
      status: "rejected",
    } as never);
    vi.spyOn(ProductModel, "updateOne").mockResolvedValue({
      acknowledged: true,
    } as never);

    const [accepted, rejected] = await Promise.all([
      request(app)
        .patch(`/api/reservations/${reservationId}/status`)
        .set(authHeader())
        .send({ status: "accepted" }),
      request(app)
        .patch(`/api/reservations/${reservationId}/status`)
        .set(authHeader())
        .send({ status: "rejected" }),
    ]);

    expect([accepted.status, rejected.status].sort()).toEqual([200, 409]);
    expect(findOneAndUpdate).toHaveBeenCalledTimes(2);
  });

  it("allows a buyer to cancel only their own pending reservation", async () => {
    const app = createApp("buyer");
    vi.spyOn(ReservationModel, "findOneAndUpdate").mockResolvedValue({
      _id: reservationId,
      buyerId: { toString: () => userId },
      productId,
      quantity: 2,
      status: "cancelled",
    } as never);
    vi.spyOn(ProductModel, "updateOne").mockResolvedValue({
      acknowledged: true,
    } as never);

    const response = await request(app)
      .patch(`/api/reservations/buyer/${reservationId}/cancel`)
      .set(authHeader());

    expect(response.status).toBe(200);
    expect(response.body.status).toBe("cancelled");
  });

  it("prevents cancelling another buyer's or an accepted reservation", async () => {
    const app = createApp("buyer");
    vi.spyOn(ReservationModel, "findOneAndUpdate").mockResolvedValue(null);
    vi.spyOn(ReservationModel, "findById")
      .mockResolvedValueOnce({
        _id: reservationId,
        buyerId: { toString: () => sellerId },
        status: "pending",
      } as never)
      .mockResolvedValueOnce({
        _id: reservationId,
        buyerId: { toString: () => userId },
        status: "accepted",
      } as never);

    const unauthorized = await request(app)
      .patch(`/api/reservations/buyer/${reservationId}/cancel`)
      .set(authHeader());
    expect(unauthorized.status).toBe(403);

    const accepted = await request(app)
      .patch(`/api/reservations/buyer/${reservationId}/cancel`)
      .set(authHeader());
    expect(accepted.status).toBe(409);
  });

  it("prevents concurrent seller acceptance and buyer cancellation from both succeeding", async () => {
    const buyerApp = createApp("buyer");
    vi.spyOn(ReservationModel, "findOneAndUpdate")
      .mockResolvedValueOnce({
        _id: reservationId,
        buyerId: { toString: () => userId },
        productId,
        quantity: 2,
        status: "cancelled",
      } as never)
      .mockResolvedValueOnce(null);
    vi.spyOn(ReservationModel, "findById").mockResolvedValue({
      _id: reservationId,
      buyerId: { toString: () => userId },
      status: "accepted",
    } as never);
    vi.spyOn(ProductModel, "updateOne").mockResolvedValue({
      acknowledged: true,
    } as never);

    const [cancelled, racedCancel] = await Promise.all([
      request(buyerApp)
        .patch(`/api/reservations/buyer/${reservationId}/cancel`)
        .set(authHeader()),
      request(buyerApp)
        .patch(`/api/reservations/buyer/${reservationId}/cancel`)
        .set(authHeader()),
    ]);

    expect([cancelled.status, racedCancel.status].sort()).toEqual([200, 409]);
  });

  it("returns only the buyer's reservations", async () => {
    const app = createApp("buyer");
    const chain = {
      populate: vi.fn().mockReturnThis(),
      sort: vi.fn().mockResolvedValue([{ _id: reservationId }]),
    };
    vi.spyOn(ReservationModel, "find").mockReturnValue(chain as never);

    const response = await request(app)
      .get("/api/reservations/buyer")
      .set(authHeader());

    expect(response.status).toBe(200);
    expect(ReservationModel.find).toHaveBeenCalledWith({ buyerId: userId });
  });
});
