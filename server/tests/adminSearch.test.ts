import { getJwtSecret } from "../utils/jwtSecret.js";
import express from "express";
import jwt from "jsonwebtoken";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OrderModel } from "../models/Order.js";
import { ProductModel } from "../models/Product.js";
import { UserModel } from "../models/User.js";
import adminOrdersRouter from "../routes/admin-orders.js";
import adminProductsRouter from "../routes/admin-products.js";
import adminUsersRouter from "../routes/admin-users.js";

const adminId = "64b000000000000000000001";
const jwtSecret = process.env.JWT_SECRET || getJwtSecret();

function createApp() {
  const app = express();
  app.use("/api/admin/users", adminUsersRouter);
  app.use("/api/admin/products", adminProductsRouter);
  app.use("/api/admin/orders", adminOrdersRouter);
  vi.spyOn(UserModel, "findById").mockReturnValue({
    select: vi.fn().mockResolvedValue({ _id: adminId, role: "admin" }),
    then: (resolve: (value: unknown) => unknown) =>
      Promise.resolve({ _id: adminId, role: "admin" }).then(resolve),
  } as never);
  return app;
}

function authHeader() {
  return { Authorization: `Bearer ${jwt.sign({ userId: adminId }, jwtSecret)}` };
}

function mockQuery(result: unknown[] = []) {
  const query: Record<string, any> = {};
  for (const method of ["select", "sort", "skip", "limit", "populate", "lean"]) {
    query[method] = vi.fn(() => query);
  }
  query.then = (resolve: (value: unknown[]) => unknown) =>
    Promise.resolve(result).then(resolve);
  return query;
}

afterEach(() => vi.restoreAllMocks());

describe("admin search treats query text literally", () => {
  it("escapes regular-expression metacharacters in user search", async () => {
    vi.spyOn(UserModel, "countDocuments").mockResolvedValue(0);
    vi.spyOn(UserModel, "find").mockReturnValue(mockQuery() as never);
    const app = createApp();

    const response = await request(app)
      .get("/api/admin/users?search=a.*")
      .set(authHeader());

    expect(response.status).toBe(200);
    expect(UserModel.find).toHaveBeenCalledWith({
      role: { $in: ["buyer", "seller", "admin"] },
      $or: [
        { name: { $regex: "a\\.\\*", $options: "i" } },
        { phone: { $regex: "a\\.\\*", $options: "i" } },
        { email: { $regex: "a\\.\\*", $options: "i" } },
      ],
    });
  });

  it("escapes regular-expression metacharacters in product search", async () => {
    vi.spyOn(ProductModel, "countDocuments").mockResolvedValue(0);
    vi.spyOn(ProductModel, "find").mockReturnValue(mockQuery() as never);
    const app = createApp();

    const response = await request(app)
      .get("/api/admin/products?search=a.*")
      .set(authHeader());

    expect(response.status).toBe(200);
    expect(ProductModel.find).toHaveBeenCalledWith({
      $or: [
        { title: { $regex: "a\\.\\*", $options: "i" } },
        { description: { $regex: "a\\.\\*", $options: "i" } },
      ],
    });
  });

  it("escapes regular-expression metacharacters in order search", async () => {
    vi.spyOn(OrderModel, "countDocuments").mockResolvedValue(0);
    vi.spyOn(OrderModel, "find").mockReturnValue(mockQuery() as never);
    const app = createApp();

    const response = await request(app)
      .get("/api/admin/orders?search=a.*")
      .set(authHeader());

    expect(response.status).toBe(200);
    expect(OrderModel.find).toHaveBeenCalledWith({
      $or: [
        { orderId: { $regex: "a\\.\\*", $options: "i" } },
        { buyerPhone: { $regex: "a\\.\\*", $options: "i" } },
        { buyerName: { $regex: "a\\.\\*", $options: "i" } },
      ],
    });
  });

  it("prevents user management from deleting an Admin account", async () => {
    const response = await request(createApp())
      .delete(`/api/admin/users/${adminId}`)
      .set(authHeader());

    expect(response.status).toBe(409);
    expect(response.body.error).toMatch(/Admin accounts cannot be deleted/);
  });

  it("prevents user management from suspending an Admin account", async () => {
    const response = await request(createApp())
      .put(`/api/admin/users/${adminId}/suspend`)
      .set(authHeader());

    expect(response.status).toBe(409);
    expect(response.body.error).toMatch(/Admin accounts cannot be suspended/);
  });
});
