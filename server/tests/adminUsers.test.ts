import { getJwtSecret } from "../utils/jwtSecret.js";
import express from "express";
import jwt from "jsonwebtoken";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UserModel } from "../models/User.js";
import adminUsersRouter from "../routes/admin-users.js";
import { adminAccountFilter } from "../utils/adminAccountFilter.js";

const adminId = "64b000000000000000000001";
const jwtSecret = process.env.JWT_SECRET || getJwtSecret();

function createApp() {
  const app = express();
  app.use("/api/admin/users", adminUsersRouter);
  vi.spyOn(UserModel, "findById").mockReturnValue({
    select: vi.fn().mockResolvedValue({ _id: adminId, role: "admin" }),
  } as never);
  return app;
}

function authHeader() {
  return {
    Authorization: `Bearer ${jwt.sign({ userId: adminId }, jwtSecret)}`,
  };
}

function mockUserQuery(users: unknown[]) {
  const query = {
    select: vi.fn().mockReturnThis(),
    sort: vi.fn().mockReturnThis(),
    skip: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    lean: vi.fn().mockResolvedValue(users),
  };
  vi.spyOn(UserModel, "find").mockReturnValue(query as never);
  return query;
}

afterEach(() => vi.restoreAllMocks());

describe("admin user listing", () => {
  it("lists Buyers, Sellers, and Admins using the dashboard's account filter", async () => {
    const accounts = [
      { _id: "buyer-1", name: "Test Buyer", phone: "09111111111", role: "buyer" },
      {
        _id: "seller-1",
        name: "Test Seller",
        phone: "09111111112",
        role: "seller",
        isSuspended: true,
      },
      { _id: "admin-1", name: "Test Admin", phone: "09111111113", role: "admin" },
    ];
    const query = mockUserQuery(accounts);
    vi.spyOn(UserModel, "countDocuments").mockResolvedValue(3 as never);

    const response = await request(createApp())
      .get("/api/admin/users")
      .set(authHeader());

    expect(response.status).toBe(200);
    expect(UserModel.countDocuments).toHaveBeenCalledWith(adminAccountFilter());
    expect(UserModel.find).toHaveBeenCalledWith(adminAccountFilter());
    expect(query.select).toHaveBeenCalledWith("-password");
    expect(query.skip).toHaveBeenCalledWith(0);
    expect(query.limit).toHaveBeenCalledWith(20);
    expect(response.body.total).toBe(3);
    expect(response.body.users.map((user: { role: string }) => user.role)).toEqual([
      "buyer",
      "seller",
      "admin",
    ]);
    expect(response.body.users[1].isSuspended).toBe(true);
  });

  it("uses the same role, status, search, and pagination filter for count and list", async () => {
    const query = mockUserQuery([
      { _id: "seller-2", name: "Matching Seller", role: "seller" },
    ]);
    vi.spyOn(UserModel, "countDocuments").mockResolvedValue(3 as never);

    const response = await request(createApp())
      .get(
        "/api/admin/users?role=seller&search=a.*&suspended=false&page=2&limit=1"
      )
      .set(authHeader());

    const filter = {
      role: "seller",
      isSuspended: { $ne: true },
      $or: [
        { name: { $regex: "a\\.\\*", $options: "i" } },
        { phone: { $regex: "a\\.\\*", $options: "i" } },
        { email: { $regex: "a\\.\\*", $options: "i" } },
      ],
    };
    expect(response.status).toBe(200);
    expect(UserModel.countDocuments).toHaveBeenCalledWith(filter);
    expect(UserModel.find).toHaveBeenCalledWith(filter);
    expect(query.skip).toHaveBeenCalledWith(1);
    expect(query.limit).toHaveBeenCalledWith(1);
    expect(response.body).toMatchObject({
      users: [{ _id: "seller-2", role: "seller" }],
      total: 3,
      page: 2,
      pages: 3,
    });
  });

  it("rejects unsupported roles and invalid pagination before querying", async () => {
    const countDocuments = vi.spyOn(UserModel, "countDocuments");
    const find = vi.spyOn(UserModel, "find");
    const response = await request(createApp())
      .get("/api/admin/users?role=ghost&page=0")
      .set(authHeader());

    expect(response.status).toBe(400);
    expect(countDocuments).not.toHaveBeenCalled();
    expect(find).not.toHaveBeenCalled();
  });
});
