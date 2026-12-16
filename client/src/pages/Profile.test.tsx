import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const authState = vi.hoisted(() => ({
  role: "buyer" as "buyer" | "seller",
  name: "Synthetic user",
}));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: {
      id: "synthetic-user",
      role: authState.role,
      name: authState.name,
      email: "synthetic@example.test",
      phone: "00000000000",
      address: "QA address",
      idVerificationStatus: "pending",
    },
    isAuthenticated: true,
    logout: vi.fn(),
    updateProfile: vi.fn(),
  }),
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
    useLocation: () => ["/profile", vi.fn()],
  };
});

vi.mock("axios", () => ({ default: { put: vi.fn() } }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import Profile from "./Profile.js";

describe("Profile role icons", () => {
  it("preserves Buyer profile icons", () => {
    authState.role = "buyer";
    const markup = renderToStaticMarkup(createElement(Profile));

    expect(markup).toContain("lucide-mail");
    expect(markup).toContain("lucide-phone");
    expect(markup).toContain("lucide-map-pin");
  });

  it("renders Seller profile controls and information without icons", () => {
    authState.role = "seller";
    const markup = renderToStaticMarkup(createElement(Profile));

    expect(markup).toContain("Account Information");
    expect(markup).toContain("Change Password");
    expect(markup).not.toContain("lucide-");
  });

  it("wraps long names within the mobile profile card", () => {
    authState.role = "buyer";
    authState.name = "MOBILE_QA_20261215_2129_c503f81cda Buyer";
    const markup = renderToStaticMarkup(createElement(Profile));

    expect(markup).toContain("break-words");
    expect(markup).toContain(authState.name);
  });
});
