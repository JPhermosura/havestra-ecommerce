import { randomBytes } from "node:crypto";

const developmentJwtSecret = randomBytes(32).toString("hex");

export function getJwtSecret(environment: NodeJS.ProcessEnv = process.env) {
  const configuredSecret = environment.JWT_SECRET?.trim();
  if (
    environment.NODE_ENV === "development" &&
    environment.DATABASE_ENV === "qa"
  ) {
    if (!configuredSecret || !/^[a-f0-9]{64}$/i.test(configuredSecret)) {
      throw new Error(
        "Local QA requires a 32-byte hexadecimal JWT_SECRET in .env.qa."
      );
    }
    return configuredSecret;
  }

  if (configuredSecret) {
    return configuredSecret;
  }

  if (
    environment.NODE_ENV === "development" ||
    environment.NODE_ENV === "test"
  ) {
    return developmentJwtSecret;
  }

  throw new Error("JWT_SECRET must be configured outside development and test.");
}
