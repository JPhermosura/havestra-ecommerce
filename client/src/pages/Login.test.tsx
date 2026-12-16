import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    login: vi.fn(),
    user: null,
    isAuthenticated: false,
    isLoading: false,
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
    useLocation: () => ["/login", vi.fn()],
  };
});

import Login from "./Login.js";

describe("Login mobile controls", () => {
  it("renders both credential fields at 44px minimum height", () => {
    const markup = renderToStaticMarkup(createElement(Login));
    const inputs = markup.match(/<input\b[^>]*>/g) ?? [];

    expect(inputs).toHaveLength(2);
    expect(inputs.every(input => input.includes("h-11"))).toBe(true);
    expect(markup).toContain('for="login-phone"');
    expect(markup).toContain('id="login-phone"');
    expect(markup).toContain('for="login-password"');
    expect(markup).toContain('id="login-password"');
  });
});
