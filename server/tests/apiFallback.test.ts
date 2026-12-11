import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { apiFallback } from "../middleware/apiFallback.js";

describe("API fallback routing", () => {
  it("returns JSON 404 for unknown API routes", async () => {
    const app = express();
    app.use("/api", apiFallback);

    const response = await request(app).get("/api/unknown-route");

    expect(response.status).toBe(404);
    expect(response.headers["content-type"]).toMatch(/json/);
    expect(response.body).toEqual({ error: "API route not found." });
  });

  it("does not turn unknown API routes into SPA HTML success responses", async () => {
    const app = express();
    app.use("/api", apiFallback);
    app.get("*", (_req, res) =>
      res.status(200).send("<html>frontend spa</html>")
    );

    const response = await request(app).get("/api/missing");

    expect(response.status).toBe(404);
    expect(response.text).not.toContain("<html>");
  });
});
