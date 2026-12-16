import type { CorsOptions } from "cors";

export function isPrivateIPv4Address(address: string) {
  const octets = address.split(".").map(Number);
  if (
    octets.length !== 4 ||
    octets.some(octet => !Number.isInteger(octet) || octet < 0 || octet > 255)
  ) {
    return false;
  }

  return (
    octets[0] === 10 ||
    (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) ||
    (octets[0] === 192 && octets[1] === 168)
  );
}

export function resolveServerHost(environment: NodeJS.ProcessEnv = process.env) {
  const configuredHost = environment.HOST?.trim();
  if (configuredHost) return configuredHost;
  return environment.NODE_ENV === "production" ? "0.0.0.0" : "127.0.0.1";
}

export function createCorsOptions(
  environment: NodeJS.ProcessEnv = process.env
): CorsOptions {
  const allowedOrigins = new Set(
    (environment.CORS_ORIGINS || "")
      .split(",")
      .map(origin => origin.trim())
      .filter(Boolean)
  );

  return {
    origin(origin, callback) {
      callback(null, Boolean(origin && allowedOrigins.has(origin)));
    },
  };
}
