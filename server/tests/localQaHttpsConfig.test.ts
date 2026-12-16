import { describe, expect, it } from "vitest";
import {
  findActiveWifiIPv4,
  resolveLocalQaViteEnvironment,
} from "../utils/localQaHttpsConfig.js";

const projectRoot = "C:\\havestra-release-candidate";
const qaEnvironment: NodeJS.ProcessEnv = {
  DEV_HOST: "127.0.0.1",
};

describe("local QA Vite HTTPS configuration", () => {
  it("finds a private IPv4 address on the active Wi-Fi interface only", () => {
    expect(
      findActiveWifiIPv4({
        Ethernet: [
          { address: "10.0.0.12", family: "IPv4", internal: false },
        ],
        "Wi-Fi 35": [
          { address: "fe80::1", family: "IPv6", internal: false },
          { address: "192.168.86.85", family: "IPv4", internal: false },
          { address: "127.0.0.1", family: "IPv4", internal: true },
        ],
      })
    ).toBe("192.168.86.85");
  });

  it("ignores Wi-Fi addresses that are not private IPv4", () => {
    expect(
      findActiveWifiIPv4({
        "Wi-Fi": [
          { address: "169.254.1.10", family: "IPv4", internal: false },
          { address: "203.0.113.8", family: "IPv4", internal: false },
        ],
      })
    ).toBeUndefined();
  });

  it("keeps QA Vite on loopback when no mobile host is configured", () => {
    const environment = resolveLocalQaViteEnvironment(
      qaEnvironment,
      {},
      projectRoot
    );

    expect(environment.DEV_HOST).toBe("127.0.0.1");
    expect(environment.DEV_VITE_HOST).toBeUndefined();
    expect(environment.DEV_HTTPS_CERT).toBeUndefined();
  });

  it("allows a private LAN address only with certificate files under the ignored local directory", () => {
    const environment = resolveLocalQaViteEnvironment(
      qaEnvironment,
      {
        DEV_HOST: "10.0.0.36",
        DEV_HTTPS_CERT: ".local-certs/havestra-dev.pem",
        DEV_HTTPS_KEY: ".local-certs/havestra-dev-key.pem",
      },
      projectRoot,
      filePath => filePath.startsWith(`${projectRoot}\\.local-certs\\`)
    );

    expect(environment.DEV_HOST).toBe("127.0.0.1");
    expect(environment.DEV_VITE_HOST).toBe("10.0.0.36");
  });

  it("replaces a stale private host with the current Wi-Fi host and preserves TLS paths", () => {
    const environment = resolveLocalQaViteEnvironment(
      qaEnvironment,
      {
        DEV_HOST: "10.0.0.36",
        DEV_HTTPS_CERT: ".local-certs/havestra-dev.pem",
        DEV_HTTPS_KEY: ".local-certs/havestra-dev-key.pem",
      },
      projectRoot,
      filePath => filePath.startsWith(`${projectRoot}\\.local-certs\\`),
      "192.168.86.85"
    );

    expect(environment.DEV_VITE_HOST).toBe("192.168.86.85");
    expect(environment.DEV_HTTPS_CERT).toBe(
      ".local-certs/havestra-dev.pem"
    );
    expect(environment.DEV_HTTPS_KEY).toBe(
      ".local-certs/havestra-dev-key.pem"
    );
  });

  it("preserves an explicitly configured loopback host when Wi-Fi is available", () => {
    const environment = resolveLocalQaViteEnvironment(
      qaEnvironment,
      { DEV_HOST: "127.0.0.1" },
      projectRoot,
      undefined,
      "192.168.86.85"
    );

    expect(environment.DEV_VITE_HOST).toBe("127.0.0.1");
  });

  it.each([
    {
      DEV_HOST: "8.8.8.8",
      DEV_HTTPS_CERT: ".local-certs/havestra-dev.pem",
      DEV_HTTPS_KEY: ".local-certs/havestra-dev-key.pem",
    },
    {
      DEV_HOST: "10.0.0.36",
    },
    {
      DEV_HOST: "10.0.0.36",
      DEV_HTTPS_CERT: "C:\\outside\\certificate.pem",
      DEV_HTTPS_KEY: ".local-certs/havestra-dev-key.pem",
    },
  ])("rejects unsafe LAN TLS settings", settings => {
    expect(() =>
      resolveLocalQaViteEnvironment(qaEnvironment, settings, projectRoot)
    ).toThrow();
  });
});
