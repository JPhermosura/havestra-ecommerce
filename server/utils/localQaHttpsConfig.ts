import { existsSync } from "node:fs";
import path from "node:path";
import { isPrivateIPv4Address } from "./networkConfig.js";

type NetworkInterfaceAddress = {
  address: string;
  family: string | number;
  internal: boolean;
};

export function findActiveWifiIPv4(
  interfaces: Record<string, NetworkInterfaceAddress[] | undefined>
) {
  for (const [name, addresses] of Object.entries(interfaces)) {
    if (!/wi-?fi|wireless|wlan/i.test(name)) continue;
    for (const address of addresses ?? []) {
      if (
        (address.family === "IPv4" || address.family === 4) &&
        !address.internal &&
        isPrivateIPv4Address(address.address)
      ) {
        return address.address;
      }
    }
  }
  return undefined;
}

export function resolveLocalQaViteEnvironment(
  baseEnvironment: NodeJS.ProcessEnv,
  localEnvironment: Record<string, string>,
  projectRoot: string,
  fileExists: (filePath: string) => boolean = existsSync,
  activeWifiHost?: string
) {
  const environment = { ...baseEnvironment };
  if (localEnvironment.DEV_HOST !== undefined) {
    const configuredHost = localEnvironment.DEV_HOST.trim();
    const isLoopbackHost =
      configuredHost === "localhost" ||
      configuredHost === "127.0.0.1" ||
      configuredHost === "::1";
    environment.DEV_VITE_HOST =
      !isLoopbackHost &&
      isPrivateIPv4Address(configuredHost) &&
      activeWifiHost
        ? activeWifiHost
        : configuredHost;
  }
  for (const key of ["DEV_HTTPS_CERT", "DEV_HTTPS_KEY"]) {
    if (localEnvironment[key] !== undefined) {
      environment[key] = localEnvironment[key];
    }
  }

  const host = environment.DEV_VITE_HOST?.trim() || environment.DEV_HOST?.trim();
  const certificate = environment.DEV_HTTPS_CERT?.trim();
  const privateKey = environment.DEV_HTTPS_KEY?.trim();
  const isLoopbackHost =
    host === "localhost" || host === "127.0.0.1" || host === "::1";

  if (!host) {
    throw new Error("Local QA Vite must bind to an explicit host.");
  }
  if (Boolean(certificate) !== Boolean(privateKey)) {
    throw new Error("Local HTTPS requires both certificate and key paths.");
  }
  if (
    !isLoopbackHost &&
    (!isPrivateIPv4Address(host) || !certificate || !privateKey)
  ) {
    throw new Error(
      "Network access requires a private IPv4 host and local HTTPS certificate."
    );
  }

  if (certificate && privateKey) {
    const certificateDirectory = path.resolve(projectRoot, ".local-certs");
    for (const file of [certificate, privateKey]) {
      const resolvedFile = path.resolve(projectRoot, file);
      const relativeFile = path.relative(certificateDirectory, resolvedFile);
      if (
        !fileExists(resolvedFile) ||
        relativeFile === ".." ||
        relativeFile.startsWith(`..${path.sep}`) ||
        path.isAbsolute(relativeFile)
      ) {
        throw new Error(
          "HTTPS certificate files must exist under .local-certs."
        );
      }
    }
  }

  return environment;
}
