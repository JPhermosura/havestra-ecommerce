import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const authState = vi.hoisted(() => ({
  useAuth: vi.fn(),
  location: "/products",
}));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: authState.useAuth,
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
    useLocation: () => [authState.location, vi.fn()],
  };
});

vi.mock("@/components/ui/dropdown-menu", async () => {
  const { createElement } = await import("react");
  const wrapper =
    (tag: string) =>
    ({ children }: { children?: ReactNode }) =>
      createElement(tag, {}, children);
  const item = ({
    children,
    className,
    onClick,
  }: {
    children?: ReactNode;
    className?: string;
    onClick?: () => void;
  }) => createElement("button", { className, onClick }, children);
  return {
    DropdownMenu: wrapper("div"),
    DropdownMenuTrigger: wrapper("div"),
    DropdownMenuContent: wrapper("div"),
    DropdownMenuLabel: wrapper("div"),
    DropdownMenuSeparator: () => null,
    DropdownMenuItem: item,
  };
});

vi.mock("@/components/ui/avatar", async () => {
  const { createElement } = await import("react");
  const wrapper =
    (tag: string) =>
    ({
      children,
      ...props
    }: {
      children?: ReactNode;
      [key: string]: unknown;
    }) =>
      createElement(tag, props, children);
  return {
    Avatar: wrapper("span"),
    AvatarImage: wrapper("img"),
    AvatarFallback: wrapper("span"),
  };
});

vi.mock("@/components/BrandMark", () => ({ default: () => null }));

import Navbar from "./Navbar.js";

describe("Navbar navigation", () => {
  beforeEach(() => {
    authState.location = "/products";
    authState.useAuth.mockReset();
  });

  it.each(["/login", "/forgot-password"])(
    "avoids duplicating page-specific auth navigation on %s",
    location => {
      authState.location = location;
      authState.useAuth.mockReturnValue({
        isAuthenticated: false,
        user: null,
        logout: vi.fn(),
      });

      const markup = renderToStaticMarkup(createElement(Navbar));

      expect(markup).not.toContain('href="/login"');
      expect(markup).not.toContain('href="/register"');
      expect(markup).not.toContain('aria-label="Open menu"');
    }
  );

  it("omits Buyer shortcuts already provided by Buyer navigation", () => {
    authState.useAuth.mockReturnValue({
      isAuthenticated: true,
      user: { role: "buyer", name: "Synthetic buyer", phone: "00000000000" },
      logout: vi.fn(),
    });

    const markup = renderToStaticMarkup(createElement(Navbar));

    expect(markup).not.toContain("Shop Products");
    expect(markup).not.toContain("Wishlist");
    expect(markup).not.toContain("My Reservations");
    expect(markup).not.toContain('href="/reservations"');
    expect(markup).not.toContain("Dashboard");
  });

  it.each(["seller", "admin"] as const)(
    "preserves the %s Dashboard button",
    role => {
      authState.useAuth.mockReturnValue({
        isAuthenticated: true,
        user: { role, name: "Synthetic user", phone: "00000000000" },
        logout: vi.fn(),
      });

      const markup = renderToStaticMarkup(createElement(Navbar));

      expect(markup).toContain("Dashboard");
      expect(markup).toContain("Account");
      expect(markup).not.toContain("lucide-");
      expect(markup).not.toContain("👤");
      expect(markup).not.toContain("🚪");
    }
  );

  it("keeps the public mobile menu for signed-out visitors", () => {
    authState.useAuth.mockReturnValue({
      isAuthenticated: false,
      user: null,
      logout: vi.fn(),
    });

    const markup = renderToStaticMarkup(createElement(Navbar));

    expect(markup).toContain('aria-label="Open menu"');
    expect(markup).toContain('aria-controls="mobile-primary-navigation"');
  });

  it.each(["buyer", "seller", "admin"] as const)(
    "does not render a hamburger or mobile drawer for authenticated %s",
    role => {
      authState.useAuth.mockReturnValue({
        isAuthenticated: true,
        user: { role, name: "Synthetic user", phone: "00000000000" },
        logout: vi.fn(),
      });

      const markup = renderToStaticMarkup(createElement(Navbar));

      expect(markup).not.toContain('aria-label="Open menu"');
      expect(markup).not.toContain('aria-controls="mobile-primary-navigation"');
      expect(markup).not.toContain('id="mobile-primary-navigation"');
    }
  );
});
