import bcrypt from "bcryptjs";
import express from "express";
import jwt from "jsonwebtoken";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UserModel } from "../models/User.js";
import authRouter from "../routes/auth.js";
import { getJwtSecret } from "../utils/jwtSecret.js";

const userId = "64b000000000000000000001";
const password = "LocalTestPassword42!";
const jwtSecret = process.env.JWT_SECRET || getJwtSecret();

function createApp(trustProxy = false) {
  const app = express();
  if (trustProxy) app.set("trust proxy", 1);
  app.use(express.json());
  app.use("/api/auth", authRouter);
  return app;
}

afterEach(() => vi.restoreAllMocks());

describe("phone and password login", () => {
  it.each(["buyer", "seller"] as const)(
    "authenticates a %s account and returns a safe session",
    async role => {
      const passwordHash = await bcrypt.hash(password, 4);
      vi.spyOn(UserModel, "findOne").mockResolvedValue({
        _id: userId,
        role,
        phone: "09123456780",
        name: "Local QA Account",
        password: passwordHash,
        isFarmer: role === "seller",
        isSellerApproved: role !== "seller",
        isIdVerified: false,
        idVerificationStatus:
          role === "seller" ? "pending_review" : "not_submitted",
      } as never);

      const response = await request(createApp())
        .post("/api/auth/login")
        .send({ phone: " 09123456780 ", password });

      expect(response.status).toBe(200);
      expect(response.body.user).toMatchObject({
        id: userId,
        role,
        phone: "09123456780",
        name: "Local QA Account",
      });
      expect(response.body.user).not.toHaveProperty("password");
      if (role === "seller") {
        expect(response.body.user).toMatchObject({
          idVerificationStatus: "pending_review",
        });
      }
      expect(jwt.verify(response.body.token, jwtSecret)).toMatchObject({
        userId,
      });
    }
  );

  it("rejects malformed phone numbers before database lookup", async () => {
    const findUser = vi.spyOn(UserModel, "findOne");

    const response = await request(createApp())
      .post("/api/auth/login")
      .send({ phone: "123", password });

    expect(response.status).toBe(400);
    expect(findUser).not.toHaveBeenCalled();
  });

  it("throttles failed attempts for the same phone even when forwarded IPs differ", async () => {
    const phone = "09123456781";
    const findUser = vi.spyOn(UserModel, "findOne").mockResolvedValue({
      _id: userId,
      role: "buyer",
      phone,
      name: "Local QA Account",
      password: "unused-test-hash",
    } as never);
    vi.spyOn(bcrypt, "compare").mockResolvedValue(false as never);
    const app = createApp(true);

    for (let attempt = 0; attempt < 10; attempt++) {
      const response = await request(app)
        .post("/api/auth/login")
        .set("X-Forwarded-For", `198.51.100.${attempt + 1}`)
        .send({
          phone: attempt === 0 ? ` ${phone} ` : phone,
          password: "incorrect-password",
        });

      expect(response.status).toBe(401);
    }

    const limitedResponse = await request(app)
      .post("/api/auth/login")
      .set("X-Forwarded-For", "198.51.100.11")
      .send({ phone, password: "incorrect-password" });

    expect(limitedResponse.status).toBe(429);
    expect(findUser).toHaveBeenCalledTimes(10);
  });

  it("throttles failed login attempts by client IP across different accounts", async () => {
    const findUser = vi.spyOn(UserModel, "findOne").mockResolvedValue(null as never);
    const app = createApp(true);

    for (let attempt = 0; attempt < 30; attempt++) {
      const response = await request(app)
        .post("/api/auth/login")
        .set("X-Forwarded-For", "198.51.100.200")
        .send({
          phone: `09${String(attempt).padStart(9, "0")}`,
          password: "incorrect-password",
        });

      expect(response.status).toBe(401);
    }

    const limitedResponse = await request(app)
      .post("/api/auth/login")
      .set("X-Forwarded-For", "198.51.100.200")
      .send({ phone: "09999999999", password: "incorrect-password" });

    expect(limitedResponse.status).toBe(429);
    expect(findUser).toHaveBeenCalledTimes(30);
  });
});