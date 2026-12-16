import { X509Certificate } from "node:crypto";
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { isPrivateIPv4Address } from "../server/utils/networkConfig.js";
import { assertLocalQaConfiguration } from "../server/utils/localQaConfig.js";
import {
  findActiveWifiIPv4,
  resolveLocalQaViteEnvironment,
} from "../server/utils/localQaHttpsConfig.js";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const qaEnvironmentFile = path.join(projectRoot, ".env.qa");

if (!existsSync(qaEnvironmentFile)) {
  console.error("Local QA config is missing. Run `pnpm run qa:setup` first.");
  process.exit(1);
}

const loadedEnvironment = dotenv.config({
  path: qaEnvironmentFile,
  override: true,
  quiet: true,
});
if (loadedEnvironment.error) {
  console.error("Could not load the local QA configuration.");
  process.exit(1);
}

try {
  const database = assertLocalQaConfiguration(process.env);
  console.log(
    `QA preflight passed: ${database.host}:${database.port}/${database.databaseName}`
  );
} catch (error) {
  console.error(
    `[QA preflight] ${
      error instanceof Error ? error.message : "Configuration validation failed."
    }`
  );
  process.exit(1);
}

if (process.argv.includes("--preflight-only")) {
  process.exit(0);
}

const localEnvironmentFile = path.join(projectRoot, ".env.local");
const localEnvironment = existsSync(localEnvironmentFile)
  ? dotenv.parse(readFileSync(localEnvironmentFile))
  : {};
const activeWifiHost = findActiveWifiIPv4(networkInterfaces());
let viteEnvironment: NodeJS.ProcessEnv;
try {
  viteEnvironment = resolveLocalQaViteEnvironment(
    process.env,
    localEnvironment,
    projectRoot,
    existsSync,
    activeWifiHost
  );
  const viteHost =
    viteEnvironment.DEV_VITE_HOST?.trim() ||
    viteEnvironment.DEV_HOST?.trim() ||
    "127.0.0.1";
  const certificatePath = viteEnvironment.DEV_HTTPS_CERT?.trim();
  if (isPrivateIPv4Address(viteHost) && certificatePath) {
    const certificate = new X509Certificate(
      readFileSync(path.resolve(projectRoot, certificatePath))
    );
    if (!certificate.checkIP(viteHost)) {
      throw new Error(
        `Local HTTPS certificate does not cover ${viteHost}. Refresh it with scripts/setup-local-https.ps1 -HostAddress ${viteHost}.`
      );
    }
  }

  const protocol = certificatePath ? "https" : "http";
  const laptopHost = isPrivateIPv4Address(viteHost) ? viteHost : "localhost";
  console.log(
    `QA web (laptop): ${protocol}://${laptopHost}:5173/register`
  );
  if (isPrivateIPv4Address(viteHost)) {
    console.log(
      `QA web (same Wi-Fi): ${protocol}://${viteHost}:5173/register`
    );
  }
} catch (error) {
  console.error(
    `[QA startup] ${
      error instanceof Error ? error.message : "Local HTTPS configuration is invalid."
    }`
  );
  process.exit(1);
}

const concurrentlyCli = path.join(
  projectRoot,
  "node_modules",
  "concurrently",
  "dist",
  "bin",
  "concurrently.js"
);
const services = spawn(
  process.execPath,
  [
    concurrentlyCli,
    "--kill-others-on-fail",
    "--names",
    "api,vite",
    "pnpm run server:dev",
    "pnpm exec vite",
  ],
  {
    cwd: projectRoot,
    env: viteEnvironment,
    stdio: "inherit",
  }
);

services.on("error", error => {
  console.error(
    `[QA startup] ${error instanceof Error ? error.message : "Could not start services."}`
  );
  process.exitCode = 1;
});
services.on("exit", code => {
  process.exitCode = code ?? 1;
});
process.on("SIGINT", () => services.kill("SIGINT"));
process.on("SIGTERM", () => services.kill("SIGTERM"));
