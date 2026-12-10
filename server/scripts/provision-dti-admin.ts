import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { UserModel } from "../models/User.js";
import { resolveMongoUri } from "../utils/databaseConfig.js";

const expectedDatabaseName = "havestra";
const expectedRenderServiceName = "havestra-ecommerce";
const singleAdminIndexName = "dti_admin_singleton";
const passwordRounds = 10;
const provisionModeVariable = "DTI_ADMIN_PROVISION_MODE";
const provisionApprovalPhrase = "PROVISION DTI ADMIN";
const credentialVariables = [
  "DTI_ADMIN_EMAIL",
  "DTI_ADMIN_PHONE",
  "DTI_ADMIN_NAME",
  "DTI_ADMIN_PASSWORD",
  "DTI_ADMIN_PASSWORD_CONFIRMATION",
];

export type DtiAdminInput = {
  email: string;
  phone: string;
  name: string;
  password: string;
  passwordConfirmation: string;
};

class ProvisioningError extends Error {}

export function resolveProvisioningMongoUri(
  environment: NodeJS.ProcessEnv = process.env
) {
  const actualRenderServiceId = environment.RENDER_SERVICE_ID?.trim();
  const expectedRenderServiceId =
    environment.DTI_ADMIN_EXPECTED_RENDER_SERVICE_ID?.trim();
  if (
    environment.NODE_ENV !== "production" ||
    environment.RENDER !== "true" ||
    environment.RENDER_SERVICE_NAME !== expectedRenderServiceName ||
    environment.RENDER_SERVICE_TYPE !== "web" ||
    !actualRenderServiceId ||
    !expectedRenderServiceId ||
    actualRenderServiceId !== expectedRenderServiceId ||
    environment.RENDER_GIT_BRANCH !== "havestra-release-candidate" ||
    environment.RENDER_GIT_REPO_SLUG?.toLowerCase() !==
      "jphermosura/havestra-ecommerce" ||
    environment.IS_PULL_REQUEST === "true"
  ) {
    throw new ProvisioningError(
      "Run only in the production havestra-ecommerce service on havestra-release-candidate."
    );
  }

  const uri = resolveMongoUri(environment);
  let parsedUri: URL;
  try {
    parsedUri = new URL(uri);
  } catch {
    throw new ProvisioningError(
      "The production MongoDB target could not be validated."
    );
  }

  if (
    parsedUri.protocol !== "mongodb:" &&
    parsedUri.protocol !== "mongodb+srv:"
  ) {
    throw new ProvisioningError(
      "The production MongoDB target could not be validated."
    );
  }

  let databaseName: string;
  try {
    databaseName = decodeURIComponent(parsedUri.pathname.replace(/^\/+/, ""));
  } catch {
    throw new ProvisioningError(
      "The production MongoDB target could not be validated."
    );
  }
  const queryDatabaseName = parsedUri.searchParams.get("dbName");
  const expectedMongoAuthority =
    environment.DTI_ADMIN_EXPECTED_MONGODB_AUTHORITY?.trim().toLowerCase();
  if (
    databaseName !== expectedDatabaseName ||
    (queryDatabaseName !== null &&
      queryDatabaseName !== expectedDatabaseName) ||
    !expectedMongoAuthority ||
    parsedUri.host.toLowerCase() !== expectedMongoAuthority
  ) {
    throw new ProvisioningError(
      "MONGODB_URI must target the approved production database."
    );
  }

  return uri;
}

export function getProvisioningMode(
  environment: NodeJS.ProcessEnv = process.env
) {
  const mode = environment[provisionModeVariable];
  if (mode !== "check" && mode !== "create") {
    throw new ProvisioningError(
      "Set DTI_ADMIN_PROVISION_MODE to check or create."
    );
  }
  if (
    mode === "create" &&
    environment.DTI_ADMIN_PROVISION_APPROVAL !== provisionApprovalPhrase
  ) {
    throw new ProvisioningError(
      "The explicit DTI Admin provisioning approval is missing."
    );
  }
  return mode;
}

export function isDtiAdminProvisioningRequested(
  environment: NodeJS.ProcessEnv = process.env
) {
  return environment[provisionModeVariable] !== undefined;
}

type AdminIndexCollection = {
  listIndexes: () => { toArray: () => Promise<Array<{ name?: string }>> };
  createIndex: (
    keys: { role: 1 },
    options: {
      name: string;
      unique: true;
      partialFilterExpression: { role: "admin" };
    }
  ) => Promise<unknown>;
};

export async function createSingleAdminGuardIndex(
  collection: AdminIndexCollection
) {
  const existingIndexes = await collection.listIndexes().toArray();
  if (existingIndexes.some(index => index.name === singleAdminIndexName)) {
    throw new ProvisioningError(
      "The Admin provisioning guard already exists. Perform a read-only count and investigate before retrying."
    );
  }
  await collection.createIndex(
    { role: 1 },
    {
      name: singleAdminIndexName,
      unique: true,
      partialFilterExpression: { role: "admin" },
    }
  );
}

export function normalizeDtiAdminInput(input: DtiAdminInput) {
  const email = input.email.trim().toLowerCase();
  const phone = input.phone.trim();
  const name = input.name.trim();

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new ProvisioningError("Enter a valid Admin email address.");
  }
  if (!/^09\d{9}$/.test(phone)) {
    throw new ProvisioningError(
      "The Admin phone number must start with 09 and contain 11 digits."
    );
  }
  if (!name || name.length > 120 || /[\u0000-\u001f\u007f]/.test(name)) {
    throw new ProvisioningError("Enter a valid Admin name.");
  }
  if (
    input.password.length < 14 ||
    Buffer.byteLength(input.password, "utf8") > 72
  ) {
    throw new ProvisioningError(
      "Use an Admin password between 14 and 72 UTF-8 bytes."
    );
  }
  if (input.password !== input.passwordConfirmation) {
    throw new ProvisioningError("The password entries do not match.");
  }

  return { email, phone, name, password: input.password };
}

export function getDtiAdminInputFromEnvironment(
  environment: NodeJS.ProcessEnv = process.env
) {
  const email = environment.DTI_ADMIN_EMAIL;
  const phone = environment.DTI_ADMIN_PHONE;
  const name = environment.DTI_ADMIN_NAME;
  const password = environment.DTI_ADMIN_PASSWORD;
  const passwordConfirmation = environment.DTI_ADMIN_PASSWORD_CONFIRMATION;
  if (
    email === undefined ||
    phone === undefined ||
    name === undefined ||
    password === undefined ||
    passwordConfirmation === undefined
  ) {
    throw new ProvisioningError(
      "DTI Admin provisioning credentials are incomplete."
    );
  }

  return normalizeDtiAdminInput({
    email,
    phone,
    name,
    password,
    passwordConfirmation,
  });
}

function clearProvisioningEnvironment() {
  delete process.env[provisionModeVariable];
  delete process.env.DTI_ADMIN_PROVISION_APPROVAL;
  for (const name of credentialVariables) {
    delete process.env[name];
  }
}

export async function runDtiAdminProvisioning() {
  let insertMayHaveSucceeded = false;
  try {
    const mode = getProvisioningMode();
    const mongoUri = resolveProvisioningMongoUri();

    mongoose.set("debug", false);
    await mongoose.connect(mongoUri, {
      autoCreate: false,
      autoIndex: false,
      serverSelectionTimeoutMS: 10_000,
    });

    const database = mongoose.connection.db;
    if (!database) {
      throw new ProvisioningError(
        "The production database connection could not be confirmed."
      );
    }
    const usersCollectionExists = await database
      .listCollections({ name: UserModel.collection.name }, { nameOnly: true })
      .hasNext();
    if (!usersCollectionExists) {
      throw new ProvisioningError(
        "The expected production users collection is missing; no changes were made."
      );
    }

    const existingAdminCount = await UserModel.countDocuments({
      role: "admin",
    });
    if (existingAdminCount > 0) {
      console.log(
        `Read-only check found ${existingAdminCount} Admin account(s). No changes were made.`
      );
      return;
    }

    if (mode === "check") {
      console.log(
        "Read-only check found 0 Admin accounts. No changes were made."
      );
      return;
    }

    const input = getDtiAdminInputFromEnvironment();
    clearProvisioningEnvironment();

    const recheckedAdminCount = await UserModel.countDocuments({
      role: "admin",
    });
    if (recheckedAdminCount > 0) {
      console.log(
        `Read-only recheck found ${recheckedAdminCount} Admin account(s). No changes were made.`
      );
      return;
    }

    const conflictingAccountCount = await UserModel.countDocuments({
      $or: [{ phone: input.phone }, { email: input.email }],
    });
    if (conflictingAccountCount > 0) {
      throw new ProvisioningError(
        "An account already uses one of those identifiers. No account was changed."
      );
    }

    const passwordHash = await bcrypt.hash(input.password, passwordRounds);
    input.password = "";

    const userCollection = database.collection(UserModel.collection.name);
    await createSingleAdminGuardIndex(userCollection);

    const finalAdminCount = await UserModel.countDocuments({
      role: "admin",
    });
    if (finalAdminCount > 0) {
      console.log(
        `Admin count recheck found ${finalAdminCount} account(s). No account was created.`
      );
      return;
    }

    insertMayHaveSucceeded = true;
    await UserModel.create({
      email: input.email,
      phone: input.phone,
      name: input.name,
      password: passwordHash,
      role: "admin",
      isSuspended: false,
    });

    const [adminCount, activeAdminCount] = await Promise.all([
      UserModel.countDocuments({ role: "admin" }),
      UserModel.countDocuments({
        role: "admin",
        isSuspended: { $ne: true },
      }),
    ]);
    if (adminCount !== 1 || activeAdminCount !== 1) {
      throw new ProvisioningError(
        `Post-write verification found ${adminCount} Admin account(s), ${activeAdminCount} active. Stop and investigate; do not rerun.`
      );
    }

    insertMayHaveSucceeded = false;
    console.log(
      "Verified: exactly one active Admin account exists. No account identifiers or credentials were displayed."
    );
  } catch (error) {
    if (error instanceof ProvisioningError) {
      console.error(`[DTI Admin provisioning] ${error.message}`);
    } else {
      console.error(
        "[DTI Admin provisioning] Failed unexpectedly. Sensitive details were not logged."
      );
    }
    if (insertMayHaveSucceeded) {
      console.error(
        "[DTI Admin provisioning] An insert may have succeeded. Perform a read-only Admin count before any retry."
      );
    }
    throw error;
  } finally {
    clearProvisioningEnvironment();
    if (mongoose.connection.readyState !== 0) {
      try {
        await mongoose.disconnect();
      } catch {
        console.error(
          "[DTI Admin provisioning] Database disconnect failed. Do not rerun until the Admin count is checked."
        );
        throw new ProvisioningError(
          "Database disconnect failed. Check the Admin count before retrying."
        );
      }
    }
  }
}
