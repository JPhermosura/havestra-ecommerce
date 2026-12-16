import { describe, expect, it } from "vitest";
import {
  assertQaMongoConnection,
  assertQaMongoUri,
  resolveMongoUri,
} from "../utils/databaseConfig.js";

describe("database configuration", () => {
  it("requires the exact loopback QA database for development", () => {
    const qaEnvironment = {
      NODE_ENV: "development",
      DATABASE_ENV: "qa",
      MONGODB_URI: "mongodb://127.0.0.1:27017/havestra_qa",
    };
    expect(resolveMongoUri(qaEnvironment)).toBe(qaEnvironment.MONGODB_URI);
    expect(() => resolveMongoUri({ NODE_ENV: "development" })).toThrow(
      "Set DATABASE_ENV=qa before starting the development server."
    );
    expect(() =>
      resolveMongoUri({
        ...qaEnvironment,
        MONGO_URI: "mongodb://127.0.0.1:27017/havestra",
      })
    ).toThrow("Configure only MONGODB_URI for the dedicated local QA database.");
  });

  it.each([
    "mongodb://example.invalid:27017/havestra_qa",
    "mongodb://127.0.0.1:27017/havestra",
    "mongodb://127.0.0.1:27018/havestra_qa",
    "mongodb+srv://127.0.0.1/havestra_qa",
    "mongodb://127.0.0.1:27017/havestra_qa?dbName=havestra",
  ])("rejects unsafe QA URI %s before connection", uri => {
    expect(() => assertQaMongoUri(uri)).toThrow();
  });

  it("validates the established connection host, port, and database", () => {
    expect(() =>
      assertQaMongoConnection({
        host: "127.0.0.1",
        port: 27017,
        name: "havestra_qa",
      })
    ).not.toThrow();
    expect(() =>
      assertQaMongoConnection({
        host: "db.example",
        port: 27017,
        name: "havestra_qa",
      })
    ).toThrow();
    expect(() =>
      assertQaMongoConnection({
        host: "127.0.0.1",
        port: 27017,
        name: "havestra",
      })
    ).toThrow();
  });

  it("requires a remote MONGODB_URI in production", () => {
    expect(() => resolveMongoUri({ NODE_ENV: "production" })).toThrow(
      "MONGODB_URI must be configured in production."
    );
    expect(() =>
      resolveMongoUri({
        NODE_ENV: "production",
        MONGODB_URI: "mongodb://localhost:27017/havestra",
      })
    ).toThrow("Production MONGODB_URI must point to a remote database.");
    expect(() =>
      resolveMongoUri({
        NODE_ENV: "production",
        MONGODB_URI: "mongodb://[::1]:27017/havestra",
      })
    ).toThrow("Production MONGODB_URI must point to a remote database.");
    expect(
      resolveMongoUri({
        NODE_ENV: "production",
        MONGODB_URI: "mongodb+srv://cluster.example/havestra",
      })
    ).toBe("mongodb+srv://cluster.example/havestra");
    expect(() =>
      resolveMongoUri({
        NODE_ENV: "production",
        MONGODB_URI: "mongodb+srv://cluster.example/other",
      })
    ).toThrow("Production MONGODB_URI must target database havestra.");
    expect(() =>
      resolveMongoUri({
        NODE_ENV: "production",
        MONGODB_URI: "mongodb+srv://cluster.example/havestra?dbName=other",
      })
    ).toThrow("Production MONGODB_URI must target database havestra.");
  });
});
