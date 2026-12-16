import { describe, expect, it } from "vitest";
import { assertLocalQaConfiguration } from "../utils/localQaConfig.js";

const qaEnvironment = {
  NODE_ENV: "development",
  DATABASE_ENV: "qa",
  MONGODB_URI: "mongodb://127.0.0.1:27017/havestra_qa",
  JWT_SECRET: "a".repeat(64),
  PORT: "5000",
  HOST: "127.0.0.1",
  DEV_HOST: "127.0.0.1",
  SEED_DATA: "false",
  LOCAL_QA_TEST_OTP_ENABLED: "true",
  UNISMS_API_KEY: "",
};

describe("local QA startup configuration", () => {
  it("accepts only the dedicated local QA target and required safeguards", () => {
    expect(assertLocalQaConfiguration(qaEnvironment)).toEqual({
      host: "127.0.0.1",
      port: 27017,
      databaseName: "havestra_qa",
    });
  });

  it.each([
    { MONGODB_URI: "mongodb://127.0.0.1:27017/havestra" },
    { MONGODB_URI: "mongodb://example.invalid:27017/havestra_qa" },
    { DATABASE_ENV: "development" },
    { JWT_SECRET: "" },
    { LOCAL_QA_TEST_OTP_ENABLED: "false" },
    { UNISMS_API_KEY: "unexpected" },
    { SEED_DATA: "true" },
    { HOST: "0.0.0.0" },
    { DEV_HOST: "0.0.0.0" },
    { DTI_ADMIN_PROVISION_MODE: "create" },
  ])("rejects unsafe configuration overrides", override => {
    expect(() =>
      assertLocalQaConfiguration({ ...qaEnvironment, ...override })
    ).toThrow();
  });
});
