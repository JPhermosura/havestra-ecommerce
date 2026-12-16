import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    register: vi.fn(),
    requestRegistrationOtp: vi.fn(),
    verifyRegistrationOtp: vi.fn(),
  }),
}));

vi.mock("@/components/IdCameraScanner", () => ({
  default: () => null,
}));

vi.mock("wouter", async () => {
  const { createElement } = await import("react");
  return {
    Link: ({
      href,
      children,
      ...props
    }: {
      href: string;
      children: ReactNode;
      [key: string]: unknown;
    }) => createElement("a", { href, ...props }, children),
    useLocation: () => ["/register", vi.fn()],
  };
});

import Register, { getSellerScannerSideOnStepEntry } from "./Register.js";

describe("Register accessible fields", () => {
  it("associates the account form labels with their controls", () => {
    const markup = renderToStaticMarkup(createElement(Register));

    for (const id of [
      "registration-name",
      "registration-phone",
      "registration-password",
      "registration-confirm-password",
      "registration-account-type",
    ]) {
      expect(markup).toContain(`for="${id}"`);
      expect(markup).toContain(`id="${id}"`);
    }
  });

  it("automatically opens the required camera side when a seller enters ID verification", () => {
    expect(
      getSellerScannerSideOnStepEntry("seller", "identity", false, false, false)
    ).toBe("front");
    expect(
      getSellerScannerSideOnStepEntry("seller", "identity", true, false, false)
    ).toBe("back");
    expect(
      getSellerScannerSideOnStepEntry("seller", "identity", true, false, true)
    ).toBeNull();
    expect(
      getSellerScannerSideOnStepEntry("buyer", "identity", false, false, false)
    ).toBeNull();
    expect(
      getSellerScannerSideOnStepEntry("seller", "account", false, false, false)
    ).toBeNull();
  });
});
