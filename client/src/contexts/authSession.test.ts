import axios from "axios";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getLoginDestination,
  getRoleDashboardDestination,
  getRegistrationDestination,
  persistAuthSession,
} from "./authSession";

function installStorage(name: "localStorage" | "sessionStorage") {
  const values = new Map<string, string>();
  vi.stubGlobal(name, {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  });
  return values;
}

afterEach(() => {
  vi.unstubAllGlobals();
  delete axios.defaults.headers.common.Authorization;
});

describe("role dashboard destinations", () => {
  it.each([
    ["buyer", "/buyer"],
    ["seller", "/seller/dashboard"],
    ["admin", "/admin"],
  ] as const)("routes %s accounts to %s", (role, destination) => {
    expect(getRoleDashboardDestination(role)).toBe(destination);
  });
});

describe("login destinations", () => {
  it("preserves only supported Buyer category filters", () => {
    expect(getLoginDestination("buyer", "/login?category=Fruits")).toBe(
      "/buyer?category=Fruits"
    );
    expect(getLoginDestination("buyer", "/login?category=Vegetables")).toBe(
      "/buyer?category=Vegetables"
    );
    expect(getLoginDestination("buyer", "/login", "?category=Fruits")).toBe(
      "/buyer?category=Fruits"
    );
    expect(getLoginDestination("buyer", "/login?category=Other")).toBe(
      "/buyer"
    );
    expect(getLoginDestination("admin", "/login?category=Fruits")).toBe(
      "/admin"
    );
  });
});

describe("registration session persistence", () => {
  it.each([
    ["buyer", "/buyer"],
    ["seller", "/seller/dashboard"],
  ] as const)(
    "persists the %s registration session and selects its dashboard",
    (role, destination) => {
      const sessionStorage = installStorage("sessionStorage");
      const localStorage = installStorage("localStorage");
      const user = persistAuthSession("test-session-token", {
        id: `${role}-test-id`,
        name: "Synthetic test user",
        role,
      });

      expect(sessionStorage.get("token")).toBe("test-session-token");
      expect(JSON.parse(sessionStorage.get("user") || "{}")).toMatchObject({
        id: `${role}-test-id`,
        role,
      });
      expect(localStorage.get("token")).toBeUndefined();
      expect(localStorage.get("user")).toBeUndefined();
      expect(axios.defaults.headers.common.Authorization).toBe(
        "Bearer test-session-token"
      );
      expect(user.role).toBe(role);
      expect(getRegistrationDestination(user.role)).toBe(destination);
    }
  );

  it("keeps login state isolated between separate browser tabs", () => {
    const localStorage = installStorage("localStorage");
    const firstTab = installStorage("sessionStorage");
    persistAuthSession("buyer-token", {
      id: "buyer-test-id",
      name: "Synthetic buyer",
      role: "buyer",
    });

    const secondTab = installStorage("sessionStorage");
    persistAuthSession("seller-token", {
      id: "seller-test-id",
      name: "Synthetic seller",
      role: "seller",
    });

    expect(firstTab.get("token")).toBe("buyer-token");
    expect(JSON.parse(firstTab.get("user") || "{}").role).toBe("buyer");
    expect(secondTab.get("token")).toBe("seller-token");
    expect(JSON.parse(secondTab.get("user") || "{}").role).toBe("seller");
    expect(localStorage.size).toBe(0);
  });
});
