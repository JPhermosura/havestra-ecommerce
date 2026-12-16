import { getJwtSecret } from "../utils/jwtSecret.js";
import express from "express";
import jwt from "jsonwebtoken";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuditModel } from "../models/Audit.js";
import { ComplaintModel } from "../models/Complaint.js";
import { OrderModel } from "../models/Order.js";
import { ProductModel } from "../models/Product.js";
import { UserModel } from "../models/User.js";
import adminRouter from "../routes/admin.js";

const userId = "64b000000000000000000001";
const jwtSecret = process.env.JWT_SECRET || getJwtSecret();

function createApp(role: "admin" | "buyer" | "seller") {
  const app = express();
  app.use(express.json());
  app.use("/api/admin", adminRouter);

  vi.spyOn(UserModel, "findById").mockReturnValue({
    select: vi.fn().mockResolvedValue({ _id: userId, role }),
  } as never);

  return app;
}

function authHeader() {
  const token = jwt.sign({ userId }, jwtSecret);
  return { Authorization: `Bearer ${token}` };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("admin dashboard API", () => {
  it("requires authentication", async () => {
    const response = await request(createApp("admin")).get(
      "/api/admin/dashboard"
    );

    expect(response.status).toBe(401);
    expect(response.body.error).toBe("Authentication token missing");
  });

  it.each(["buyer", "seller"] as const)(
    "denies %s accounts access to admin dashboard data",
    async role => {
      const response = await request(createApp(role))
        .get("/api/admin/dashboard")
        .set(authHeader());

      expect(response.status).toBe(403);
      expect(response.body.error).toBe("Access denied");
    }
  );

  it("returns the dashboard summary and safe recent activity for admins", async () => {
    const createdAt = new Date("2026-10-14T00:00:00.000Z");
    const mixedAccounts = [
      { role: "buyer", isFarmer: false, isSellerApproved: false },
      { role: "buyer", isFarmer: false, isSellerApproved: false },
      { role: "seller", isFarmer: true, isSellerApproved: false },
      { role: "seller", isFarmer: true, isSellerApproved: true },
      { role: "seller", isFarmer: false, isSellerApproved: false },
      { role: "admin", isFarmer: true, isSellerApproved: false },
      { role: "admin", isFarmer: false, isSellerApproved: false },
    ] as const;
    vi.spyOn(UserModel, "countDocuments")
      .mockResolvedValueOnce(mixedAccounts.length as never)
      .mockResolvedValueOnce(
        mixedAccounts.filter(account => account.role === "buyer").length as never
      )
      .mockResolvedValueOnce(
        mixedAccounts.filter(account => account.role === "seller").length as never
      )
      .mockResolvedValueOnce(
        mixedAccounts.filter(
          account =>
            account.role === "seller" &&
            account.isFarmer &&
            !account.isSellerApproved
        ).length as never
      );
    vi.spyOn(ProductModel, "countDocuments").mockResolvedValue(8);
    vi.spyOn(OrderModel, "countDocuments")
      .mockResolvedValueOnce(19)
      .mockResolvedValueOnce(4);
    vi.spyOn(OrderModel, "aggregate").mockResolvedValue([{ total: 1250 }]);
    vi.spyOn(ComplaintModel, "countDocuments").mockResolvedValue(2);
    vi.spyOn(AuditModel, "find").mockReturnValue({
      sort: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      lean: vi
        .fn()
        .mockResolvedValue([{ action: "seller_approved", createdAt }]),
    } as never);
    vi.spyOn(OrderModel, "find").mockReturnValue({
      sort: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      lean: vi.fn().mockResolvedValue([
        {
          orderId: "HAVE-1001",
          totalAmount: 1250,
          paymentStatus: "pending",
          createdAt,
        },
      ]),
    } as never);

    const response = await request(createApp("admin"))
      .get("/api/admin/dashboard")
      .set(authHeader());

    expect(response.status).toBe(200);
    expect(UserModel.countDocuments).toHaveBeenNthCalledWith(1, {
      role: { $in: ["buyer", "seller", "admin"] },
    });
    expect(UserModel.countDocuments).toHaveBeenNthCalledWith(2, {
      role: "buyer",
    });
    expect(UserModel.countDocuments).toHaveBeenNthCalledWith(3, {
      role: "seller",
    });
    expect(UserModel.countDocuments).toHaveBeenNthCalledWith(4, {
      role: "seller",
      isFarmer: true,
      isSellerApproved: false,
    });
    expect(response.body).toEqual({
      stats: {
        users: 7,
        buyers: 2,
        sellers: 3,
        sellersPending: 1,
        products: 8,
        orders: 19,
        totalSales: 1250,
        complaints: 2,
        deliveriesActive: 4,
      },
      recentActivity: [
        { description: "seller_approved", createdAt: createdAt.toISOString() },
      ],
      recentTransactions: [
        {
          orderId: "HAVE-1001",
          totalAmount: 1250,
          paymentStatus: "pending",
          createdAt: createdAt.toISOString(),
        },
      ],
    });

  });

  it("counts exactly one Buyer, Seller, and Admin as three users", async () => {
    const accounts = [
      { role: "buyer" },
      { role: "seller", isFarmer: true, isSellerApproved: false },
      { role: "admin" },
    ];
    vi.spyOn(UserModel, "countDocuments")
      .mockResolvedValueOnce(accounts.length as never)
      .mockResolvedValueOnce(1 as never)
      .mockResolvedValueOnce(1 as never)
      .mockResolvedValueOnce(1 as never);
    vi.spyOn(ProductModel, "countDocuments").mockResolvedValue(0);
    vi.spyOn(OrderModel, "countDocuments").mockResolvedValue(0);
    vi.spyOn(OrderModel, "aggregate").mockResolvedValue([]);
    vi.spyOn(ComplaintModel, "countDocuments").mockResolvedValue(0);
    vi.spyOn(AuditModel, "find").mockReturnValue({
      sort: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      lean: vi.fn().mockResolvedValue([]),
    } as never);
    vi.spyOn(OrderModel, "find").mockReturnValue({
      sort: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      lean: vi.fn().mockResolvedValue([]),
    } as never);

    const response = await request(createApp("admin"))
      .get("/api/admin/dashboard")
      .set(authHeader());

    expect(response.status).toBe(200);
    expect(response.body.stats).toMatchObject({
      users: 3,
      buyers: 1,
      sellers: 1,
      sellersPending: 1,
    });
    expect(UserModel.countDocuments).toHaveBeenNthCalledWith(
      1,
      { role: { $in: ["buyer", "seller", "admin"] } }
    );
  });

  it.each(["buyer", "seller"] as const)(
    "denies %s accounts access to admin management",
    async role => {
      const response = await request(createApp(role))
        .post("/api/admin/create")
        .set(authHeader())
        .send({
          email: "synthetic@example.test",
          phone: "09123456780",
          name: "Synthetic Admin",
          password: "synthetic-password",
        });

      expect(response.status).toBe(403);
      expect(response.body.error).toBe("Access denied");
    }
  );

  it.each([
    { label: "short", password: "ShortPass123!" },
    { label: "over bcrypt's byte limit", password: "x".repeat(73) },
  ])("rejects an admin password that is $label", async ({ password }) => {
    const findUser = vi.spyOn(UserModel, "findOne");
    const response = await request(createApp("admin"))
      .post("/api/admin/create")
      .set(authHeader())
      .send({
        email: "synthetic@example.test",
        phone: "09123456780",
        name: "Synthetic Admin",
        password,
      });

    expect(response.status).toBe(400);
    expect(response.body.error).toBe(
      "Password must be between 14 and 72 UTF-8 bytes"
    );
    expect(findUser).not.toHaveBeenCalled();
  });

  it("preserves Admin access to the existing create-admin management route", async () => {
    vi.spyOn(UserModel, "findOne").mockResolvedValue(null as never);
    vi.spyOn(UserModel.prototype, "save").mockResolvedValue(undefined as never);
    vi.spyOn(AuditModel, "create").mockResolvedValue({} as never);

    const response = await request(createApp("admin"))
      .post("/api/admin/create")
      .set(authHeader())
      .send({
        email: "synthetic@example.test",
        phone: "09123456780",
        name: "Synthetic Admin",
        password: "StrongPass123!",
      });

    expect(response.status).toBe(201);
    expect(response.body.user.role).toBe("admin");
  });

  describe("admin audit API", () => {
    it("returns only allowlisted audit fields to administrators", async () => {
      const createdAt = new Date("2026-10-14T00:00:00.000Z");
      vi.spyOn(AuditModel, "find").mockReturnValue({
        sort: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        select: vi.fn().mockReturnThis(),
        lean: vi.fn().mockResolvedValue([
          {
            _id: "64b000000000000000000099",
            action: "seller_approved",
            createdAt,
            actorEmail: "private@example.com",
            targetEmail: "target@example.com",
            details: { phone: "private" },
          },
        ]),
      } as never);

      const response = await request(createApp("admin"))
        .get("/api/admin/audit?action=seller_approved")
        .set(authHeader());

      expect(response.status).toBe(200);
      const event = response.body.entries.find(
        (entry: { action: string }) => entry.action === "seller_approved"
      );
      expect(event).toEqual({
        id: "admin-64b000000000000000000099",
        timestamp: createdAt.toISOString(),
        action: "seller_approved",
        source: "admin_activity",
      });
      expect(JSON.stringify(response.body)).not.toContain(
        "private@example.com"
      );
      expect(JSON.stringify(response.body)).not.toContain("target@example.com");
      expect(response.body.totalPages).toBe(1);
    });

    it("validates pagination bounds", async () => {
      const response = await request(createApp("admin"))
        .get("/api/admin/audit?page=0&limit=101")
        .set(authHeader());

      expect(response.status).toBe(400);
    });
  });
});
