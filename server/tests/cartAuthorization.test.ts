import express from "express";
import jwt from "jsonwebtoken";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProductModel } from "../models/Product.js";
import { UserModel } from "../models/User.js";
import cartRouter from "../routes/cart.js";
import { getJwtSecret } from "../utils/jwtSecret.js";

const userId = "64b000000000000000000001";
const productId = "64b000000000000000000002";
const jwtSecret = process.env.JWT_SECRET || getJwtSecret();

function createApp(user: Record<string, any>) {
  const app = express();
  app.use(express.json());
  app.use("/api/cart", cartRouter);

  const query = {
    select: vi.fn().mockResolvedValue(user),
    then: (resolve: (value: Record<string, any>) => unknown) =>
      Promise.resolve(user).then(resolve),
  };
  vi.spyOn(UserModel, "findById").mockReturnValue(query as never);
  return app;
}

function authHeader() {
  const token = jwt.sign({ userId }, jwtSecret);
  return { Authorization: `Bearer ${token}` };
}

function getCartRequests(app: express.Express) {
  return [
    request(app).get("/api/cart"),
    request(app).post("/api/cart").send({ productId, quantity: 1 }),
    request(app).delete(`/api/cart/${productId}`),
    request(app).put(`/api/cart/${productId}`).send({ quantity: 2 }),
    request(app).post("/api/cart/clear"),
  ];
}

afterEach(() => vi.restoreAllMocks());

describe("Buyer-only cart API", () => {
  it.each(["seller", "admin"])(
    "rejects every cart endpoint for %s accounts",
    async role => {
      const app = createApp({
        _id: userId,
        role,
        cart: [],
        save: vi.fn(),
      });
      const productLookup = vi.spyOn(ProductModel, "findById");

      for (const endpoint of getCartRequests(app)) {
        const response = await endpoint.set(authHeader());
        expect(response.status).toBe(403);
        expect(response.body.error).toBe("Access denied");
      }

      expect(productLookup).not.toHaveBeenCalled();
    }
  );

  it("preserves Buyer cart reads and adding a product", async () => {
    const buyer = {
      _id: userId,
      role: "buyer",
      cart: [],
      save: vi.fn().mockResolvedValue(undefined),
    };
    const app = createApp(buyer);
    vi.spyOn(ProductModel, "findById").mockResolvedValue({
      _id: productId,
      name: "Synthetic produce",
      image: "synthetic-image.jpg",
      price: 12,
      category: "Produce",
    } as never);

    const readResponse = await request(app)
      .get("/api/cart")
      .set(authHeader());
    expect(readResponse.status).toBe(200);
    expect(readResponse.body.items).toEqual([]);

    const addResponse = await request(app)
      .post("/api/cart")
      .set(authHeader())
      .send({ productId, quantity: 2 });
    expect(addResponse.status).toBe(200);
    expect(addResponse.body.items).toHaveLength(1);
    expect(addResponse.body.items[0]).toMatchObject({
      productName: "Synthetic produce",
      quantity: 2,
    });
    expect(buyer.save).toHaveBeenCalled();

    const updateResponse = await request(app)
      .put(`/api/cart/${productId}`)
      .set(authHeader())
      .send({ quantity: 4 });
    expect(updateResponse.status).toBe(200);
    expect(updateResponse.body.items[0].quantity).toBe(4);

    const removeResponse = await request(app)
      .delete(`/api/cart/${productId}`)
      .set(authHeader());
    expect(removeResponse.status).toBe(200);
    expect(removeResponse.body.items).toEqual([]);

    await request(app)
      .post("/api/cart")
      .set(authHeader())
      .send({ productId, quantity: 1 });
    const clearResponse = await request(app)
      .post("/api/cart/clear")
      .set(authHeader());
    expect(clearResponse.status).toBe(200);
    expect(clearResponse.body.items).toEqual([]);
  });
});
