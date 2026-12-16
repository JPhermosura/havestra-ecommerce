import { getJwtSecret } from "../utils/jwtSecret.js";
import express from "express";
import jwt from "jsonwebtoken";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OrderModel } from "../models/Order.js";
import { ProductModel } from "../models/Product.js";
import { ProductViewModel } from "../models/ProductView.js";
import { UserModel } from "../models/User.js";
import dashboardRouter from "../routes/dashboard.js";

const buyerId = "64b000000000000000000002";
const jwtSecret = process.env.JWT_SECRET || getJwtSecret();

function createApp() {
  const app = express();
  app.use("/api", dashboardRouter);
  vi.spyOn(UserModel, "findById").mockReturnValue({
    select: vi.fn().mockResolvedValue({
      _id: buyerId,
      role: "buyer",
      cart: [],
    }),
  } as never);
  return app;
}

function authHeader() {
  const token = jwt.sign({ userId: buyerId }, jwtSecret);
  return { Authorization: `Bearer ${token}` };
}

function mockDeliveredOrders(orders: unknown[] = []) {
  const query = {
    sort: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    lean: vi.fn().mockResolvedValue(orders),
  };
  vi.spyOn(OrderModel, "find").mockReturnValue(query as never);
  return query;
}

function mockProductViews(views: unknown[] = []) {
  const query = {
    sort: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    lean: vi.fn().mockResolvedValue(views),
  };
  vi.spyOn(ProductViewModel, "find").mockReturnValue(query as never);
  return query;
}

afterEach(() => vi.restoreAllMocks());

describe("buyer dashboard metrics", () => {
  it("returns buyer-scoped order counts and delivered-order spending", async () => {
    mockDeliveredOrders();
    mockProductViews();
    const productQuery = {
      sort: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue([]),
    };
    const countResults = [4, 2, 1];
    const countDocuments = vi
      .spyOn(OrderModel, "countDocuments")
      .mockImplementation(
        () => Promise.resolve(countResults.shift() ?? 0) as never
      );
    const aggregate = vi
      .spyOn(OrderModel, "aggregate")
      .mockResolvedValue([{ _id: null, total: 875 }] as never);
    vi.spyOn(ProductModel, "find").mockReturnValue(productQuery as never);

    const response = await request(createApp())
      .get("/api/buyer")
      .set(authHeader());

    expect(response.status).toBe(200);
    expect(response.body.stats).toMatchObject({
      totalOrders: 4,
      pendingOrders: 2,
      inTransitOrders: 1,
      totalSpent: 875,
    });
    expect(response.body.recommendationType).toBe("popular");

    expect(countDocuments).toHaveBeenNthCalledWith(1, {
      buyerId,
    });
    expect(countDocuments).toHaveBeenNthCalledWith(2, {
      buyerId,
      $or: [{ deliveryStatus: "Pending" }, { status: "Pending" }],
    });
    expect(countDocuments).toHaveBeenNthCalledWith(3, {
      buyerId,
      $or: [{ deliveryStatus: "In Transit" }, { status: "In Transit" }],
    });

    const spendingMatch = vi.mocked(OrderModel.aggregate).mock.calls[0][0][0];
    expect(spendingMatch).toEqual({
      $match: {
        buyerId,
        $or: [{ status: "Delivered" }, { deliveryStatus: "Delivered" }],
      },
    });
    expect(aggregate).toHaveBeenCalledOnce();
  });

  it("returns zero spending and counts when there are no buyer orders", async () => {
    mockDeliveredOrders();
    mockProductViews();
    const productQuery = {
      sort: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue([]),
    };
    vi.spyOn(OrderModel, "countDocuments").mockResolvedValue(0);
    vi.spyOn(OrderModel, "aggregate").mockResolvedValue([]);
    vi.spyOn(ProductModel, "find").mockReturnValue(productQuery as never);

    const response = await request(createApp())
      .get("/api/buyer")
      .set(authHeader());

    expect(response.status).toBe(200);
    expect(response.body.stats).toMatchObject({
      totalOrders: 0,
      pendingOrders: 0,
      inTransitOrders: 0,
      totalSpent: 0,
    });
  });

  it("recommends available products from categories in recent delivered orders", async () => {
    const purchasedProductId = "64b000000000000000000101";
    const recommendedProduct = {
      _id: "64b000000000000000000102",
      category: "Fruits",
    };
    const deliveredOrders = mockDeliveredOrders([
      { items: [{ productId: purchasedProductId }] },
      { items: [{ productId: purchasedProductId }] },
    ]);
    mockProductViews();
    vi.spyOn(OrderModel, "countDocuments").mockResolvedValue(0);
    vi.spyOn(OrderModel, "aggregate").mockResolvedValue([] as never);

    const featuredQuery = {
      sort: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue([]),
    };
    const categoryQuery = {
      select: vi.fn().mockReturnThis(),
      lean: vi.fn().mockResolvedValue([
        { _id: purchasedProductId, category: "Fruits" },
        { _id: purchasedProductId, category: "Fruits" },
      ]),
    };
    const recommendationQuery = {
      sort: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue([recommendedProduct]),
    };
    const productFind = vi
      .spyOn(ProductModel, "find")
      .mockImplementation((filter: Record<string, any>) => {
        if (filter._id?.$in) return categoryQuery as never;
        if (filter._id?.$nin) return recommendationQuery as never;
        return featuredQuery as never;
      });

    const response = await request(createApp())
      .get("/api/buyer")
      .set(authHeader());

    expect(response.status).toBe(200);
    expect(response.body.recommendationType).toBe("purchase_history");
    expect(response.body.recommendedProducts).toEqual([recommendedProduct]);
    expect(deliveredOrders.sort).toHaveBeenCalledWith({ createdAt: -1 });
    expect(deliveredOrders.limit).toHaveBeenCalledWith(20);
    expect(productFind).toHaveBeenCalledWith({
      category: { $in: ["Fruits"] },
      _id: { $nin: [purchasedProductId] },
      isActive: { $ne: false },
      status: { $ne: "inactive" },
      approvalStatus: { $nin: ["pending", "rejected"] },
      availability: "available",
      stock: { $gt: 0 },
    });
  });

  it("uses only the buyer's recent browsing history for recommendations", async () => {
    mockDeliveredOrders();
    const viewedProductId = "64b000000000000000000103";
    const productViews = mockProductViews([{ productId: viewedProductId }]);
    vi.spyOn(OrderModel, "countDocuments").mockResolvedValue(0);
    vi.spyOn(OrderModel, "aggregate").mockResolvedValue([] as never);

    const featuredQuery = {
      sort: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue([]),
    };
    const categoryQuery = {
      select: vi.fn().mockReturnThis(),
      lean: vi.fn().mockResolvedValue([
        { _id: viewedProductId, category: "Vegetables" },
      ]),
    };
    const recommendationQuery = {
      sort: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue([{ _id: "64b000000000000000000104" }]),
    };
    const productFind = vi
      .spyOn(ProductModel, "find")
      .mockImplementation((filter: Record<string, any>) => {
        if (filter._id?.$in) return categoryQuery as never;
        if (filter._id?.$nin) return recommendationQuery as never;
        return featuredQuery as never;
      });

    const response = await request(createApp())
      .get("/api/buyer")
      .set(authHeader());

    expect(response.status).toBe(200);
    expect(response.body.recommendationType).toBe("browsing_history");
    expect(response.body.hasBrowsingHistory).toBe(true);
    expect(productViews.sort).toHaveBeenCalledWith({ viewedAt: -1 });
    expect(productFind).toHaveBeenCalledWith({
      category: { $in: ["Vegetables"] },
      _id: { $nin: [viewedProductId] },
      isActive: { $ne: false },
      status: { $ne: "inactive" },
      approvalStatus: { $nin: ["pending", "rejected"] },
      availability: "available",
      stock: { $gt: 0 },
    });
  });
});
