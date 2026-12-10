import axios from "axios";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getRegistrationDestination,
  persistAuthSession,
} from "./authSession";

function installLocalStorage() {
  const values = new Map<string, string>();
  vi.stubGlobal("localStorage", {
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

describe("registration session persistence", () => {
  it.each([
    ["buyer", "/buyer"],
    ["seller", "/seller/dashboard"],
  ] as const)(
    "persists the %s registration session and selects its dashboard",
    (role, destination) => {
      const storage = installLocalStorage();
      const user = persistAuthSession("test-session-token", {
        id: `${role}-test-id`,
        name: "Synthetic test user",
        role,
      });

      expect(storage.get("token")).toBe("test-session-token");
      expect(JSON.parse(storage.get("user") || "{}")).toMatchObject({
        id: `${role}-test-id`,
        role,
      });
      expect(axios.defaults.headers.common.Authorization).toBe(
        "Bearer test-session-token"
      );
      expect(user.role).toBe(role);
      expect(getRegistrationDestination(user.role)).toBe(destination);
    }
  );
});
