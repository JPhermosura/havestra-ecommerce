import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { resolve } from "node:path";
import { StringDecoder } from "node:string_decoder";
import { fileURLToPath } from "node:url";
import { UserModel } from "../models/User.js";
import { resolveMongoUri } from "../utils/databaseConfig.js";

const expectedDatabaseName = "havestra";
const passwordRounds = 10;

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
  if (
    environment.NODE_ENV !== "production" ||
    environment.RENDER !== "true" ||
    environment.RENDER_SERVICE_NAME !== "havestra-ecommerce" ||
    environment.RENDER_SERVICE_TYPE !== "web" ||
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
  if (
    databaseName !== expectedDatabaseName ||
    (queryDatabaseName !== null && queryDatabaseName !== expectedDatabaseName)
  ) {
    throw new ProvisioningError(
      "MONGODB_URI must target the expected production database."
    );
  }

  return uri;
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

function assertInteractiveTerminal() {
  if (
    !process.stdin.isTTY ||
    !process.stdout.isTTY ||
    typeof process.stdin.setRawMode !== "function"
  ) {
    throw new ProvisioningError(
      "Run this procedure from an interactive Render Shell terminal."
    );
  }
}

function readHiddenLine(prompt: string) {
  const stdin = process.stdin;
  const stdout = process.stdout;
  const decoder = new StringDecoder("utf8");

  stdout.write(prompt);
  stdin.setRawMode(true);
  stdin.resume();

  return new Promise<string>((resolve, reject) => {
    let value = "";
    let finished = false;

    const cleanup = () => {
      stdin.off("data", onData);
      stdin.setRawMode(false);
      stdin.pause();
    };

    const finish = (error?: Error) => {
      if (finished) return;
      finished = true;
      cleanup();
      stdout.write("\n");
      if (error) reject(error);
      else resolve(value);
    };

    const onData = (chunk: Buffer) => {
      for (const character of decoder.write(chunk)) {
        if (character === "\u0003" || character === "\u0004") {
          finish(new ProvisioningError("Provisioning was cancelled."));
          return;
        }
        if (character === "\r" || character === "\n") {
          finish();
          return;
        }
        if (character === "\u007f" || character === "\b") {
          value = Array.from(value).slice(0, -1).join("");
          continue;
        }
        if (character >= " " && character !== "\u007f") value += character;
      }
    };

    stdin.on("data", onData);
  });
}

async function promptDtiAdminInput() {
  let password = "";
  let passwordConfirmation = "";
  try {
    password = await readHiddenLine("DTI Admin password (input hidden): ");
    passwordConfirmation = await readHiddenLine(
      "Confirm DTI Admin password (input hidden): "
    );
    return normalizeDtiAdminInput({
      email: await readHiddenLine("DTI-approved email (input hidden): "),
      phone: await readHiddenLine("DTI-approved phone (input hidden): "),
      name: await readHiddenLine("DTI Admin display name (input hidden): "),
      password,
      passwordConfirmation,
    });
  } finally {
    password = "";
    passwordConfirmation = "";
  }
}

let insertMayHaveSucceeded = false;

async function main() {
  assertInteractiveTerminal();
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

  console.log("Read-only check found 0 Admin accounts.");
  const confirmation = await readHiddenLine(
    'Type "PROVISION DTI ADMIN" to continue (input hidden): '
  );
  if (confirmation !== "PROVISION DTI ADMIN") {
    console.log("Confirmation did not match. No changes were made.");
    return;
  }

  const input = await promptDtiAdminInput();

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
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  void main()
    .catch(error => {
      if (error instanceof ProvisioningError) {
        console.error(error.message);
      } else {
        console.error(
          "Provisioning failed unexpectedly. Sensitive details were not logged."
        );
      }
      if (insertMayHaveSucceeded) {
        console.error(
          "An insert may have succeeded. Perform a read-only Admin count before any retry."
        );
      }
      process.exitCode = 1;
    })
    .finally(async () => {
      if (mongoose.connection.readyState !== 0) {
        try {
          await mongoose.disconnect();
        } catch {
          console.error(
            "Database disconnect failed. Do not rerun until the Admin count is checked."
          );
          process.exitCode = 1;
        }
      }
    });
}
