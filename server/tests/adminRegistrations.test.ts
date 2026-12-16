import express from "express";
import jwt from "jsonwebtoken";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UserModel } from "../models/User.js";
import { getJwtSecret } from "../utils/jwtSecret.js";
import registrationsRouter from "../routes/admin-registrations.js";

const userId = "64b000000000000000000001";

function createApp(role?: "admin" | "buyer" | "seller") {
  const app = express();
  app.use("/api/admin/registrations", registrationsRouter);
  if (role) {
    vi.spyOn(UserModel, "findById").mockReturnValue({
      select: vi.fn().mockResolvedValue({ _id: userId, role }),
    } as never);
  }
  return app;
}

function authHeader() {
  const token = jwt.sign({ userId }, getJwtSecret());
  return { Authorization: `Bearer ${token}` };
}

function registrationQuery(users: unknown[]) {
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

afterEach(() => {
  vi.restoreAllMocks();
});

describe("admin registration listing", () => {
  it("requires authentication", async () => {
    const response = await request(createApp()).get("/api/admin/registrations");

    expect(response.status).toBe(401);
  });

  it.each(["buyer", "seller"] as const)(
    "denies %s accounts access",
    async role => {
      const response = await request(createApp(role))
        .get("/api/admin/registrations")
        .set(authHeader());

      expect(response.status).toBe(403);
    }
  );

  it("searches and filters registrations with pagination and safe detail fields", async () => {
    const createdAt = new Date("2026-10-14T00:00:00.000Z");
    const query = registrationQuery([
      {
        _id: userId,
        name: "Rejected Seller",
        phone: "09123456780",
        email: "seller@example.test",
        role: "seller",
        isFarmer: false,
        isSellerApproved: false,
        idVerificationStatus: "pending_review",
        farmName: "Example Farm",
        farmLocation: "Western Visayas",
        createdAt,
        password: "must-not-return",
        idFrontDocumentId: "private-document-key",
        idFrontImage: "private-document-url",
        otp: "private-otp",
      },
    ]);
    vi.spyOn(UserModel, "countDocuments").mockResolvedValue(25);

    const response = await request(createApp("admin"))
      .get("/api/admin/registrations?role=seller&search=.%2B&page=2&limit=10")
      .set(authHeader());

    const filter = {
      role: "seller",
      $or: [
        { name: { $regex: "\\.\\+", $options: "i" } },
        { phone: { $regex: "\\.\\+", $options: "i" } },
      ],
    };
    expect(response.status).toBe(200);
    expect(UserModel.countDocuments).toHaveBeenCalledWith(filter);
    expect(UserModel.find).toHaveBeenCalledWith(filter);
    expect(query.select).toHaveBeenCalledWith(
      "name phone email role isFarmer isSellerApproved idVerificationStatus createdAt farmName farmLocation"
    );
    expect(query.sort).toHaveBeenCalledWith({ createdAt: -1 });
    expect(query.skip).toHaveBeenCalledWith(10);
    expect(query.limit).toHaveBeenCalledWith(10);
    expect(response.body).toEqual({
      registrations: [
        {
          id: userId,
          name: "Rejected Seller",
          phone: "09123456780",
          email: "seller@example.test",
          role: "seller",
          registeredAt: createdAt.toISOString(),
          sellerVerification: "rejected",
          idVerificationStatus: "pending_review",
          farmName: "Example Farm",
          farmLocation: "Western Visayas",
        },
      ],
      total: 25,
      page: 2,
      limit: 10,
      pages: 3,
    });
    expect(JSON.stringify(response.body)).not.toContain("must-not-return");
    expect(JSON.stringify(response.body)).not.toContain("private-document");
    expect(JSON.stringify(response.body)).not.toContain("private-otp");
  });

  it("includes only Buyers and Sellers in the All filter", async () => {
    registrationQuery([]);
    vi.spyOn(UserModel, "countDocuments").mockResolvedValue(0);

    const response = await request(createApp("admin"))
      .get("/api/admin/registrations?role=all")
      .set(authHeader());

    expect(response.status).toBe(200);
    expect(UserModel.countDocuments).toHaveBeenCalledWith({
      role: { $in: ["buyer", "seller"] },
    });
  });

  it("reports pending, approved, and rejected Seller application states", async () => {
    registrationQuery([
      {
        _id: "64b000000000000000000002",
        name: "Pending Seller",
        phone: "09123456781",
        role: "seller",
        isFarmer: true,
        isSellerApproved: false,
      },
      {
        _id: "64b000000000000000000003",
        name: "Approved Seller",
        phone: "09123456782",
        role: "seller",
        isFarmer: true,
        isSellerApproved: true,
      },
      {
        _id: "64b000000000000000000004",
        name: "Rejected Seller",
        phone: "09123456783",
        role: "seller",
        isFarmer: false,
        isSellerApproved: false,
      },
    ]);
    vi.spyOn(UserModel, "countDocuments").mockResolvedValue(3);

    const response = await request(createApp("admin"))
      .get("/api/admin/registrations?role=seller")
      .set(authHeader());

    expect(response.status).toBe(200);
    expect(
      response.body.registrations.map(
        (registration: { sellerVerification: string }) =>
          registration.sellerVerification
      )
    ).toEqual(["pending", "approved", "rejected"]);
  });

  it("rejects invalid filters and pagination", async () => {
    const countDocuments = vi.spyOn(UserModel, "countDocuments");

    const invalidRole = await request(createApp("admin"))
      .get("/api/admin/registrations?role=admin")
      .set(authHeader());
    const invalidPage = await request(createApp("admin"))
      .get("/api/admin/registrations?page=0")
      .set(authHeader());

    expect(invalidRole.status).toBe(400);
    expect(invalidPage.status).toBe(400);
    expect(countDocuments).not.toHaveBeenCalled();
  });
});
