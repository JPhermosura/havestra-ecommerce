import { getJwtSecret } from "./jwtSecret.js";
import {
  assertQaMongoUri,
  resolveMongoUri,
} from "./databaseConfig.js";

export function assertLocalQaConfiguration(
  environment: NodeJS.ProcessEnv = process.env
) {
  if (
    environment.NODE_ENV !== "development" ||
    environment.DATABASE_ENV !== "qa"
  ) {
    throw new Error("Local QA requires NODE_ENV=development and DATABASE_ENV=qa.");
  }

  const mongoUri = resolveMongoUri(environment);
  const database = assertQaMongoUri(mongoUri);
  getJwtSecret(environment);

  if (
    environment.LOCAL_QA_TEST_OTP_ENABLED !== "true" ||
    environment.UNISMS_API_KEY?.trim()
  ) {
    throw new Error(
      "Local QA requires explicit OTP mocking and disabled UniSMS credentials."
    );
  }
  if (environment.SEED_DATA !== "false") {
    throw new Error("Local QA requires SEED_DATA=false.");
  }
  if (
    environment.HOST !== "127.0.0.1" ||
    environment.DEV_HOST !== "127.0.0.1" ||
    environment.PORT !== "5000"
  ) {
    throw new Error(
      "Local QA servers must bind to loopback on backend port 5000."
    );
  }
  if (environment.DTI_ADMIN_PROVISION_MODE !== undefined) {
    throw new Error("Admin provisioning must be disabled in local QA.");
  }

  return database;
}
