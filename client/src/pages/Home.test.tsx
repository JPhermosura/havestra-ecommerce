import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const authState = vi.hoisted(() => ({ isAuthenticated: false }));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ isAuthenticated: authState.isAuthenticated }),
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
  };
});

import Home from "./Home.js";

describe("Home product navigation", () => {
  beforeEach(() => {
    authState.isAuthenticated = false;
  });

  it("preserves category intent through Buyer login without using the shop route", () => {
    const markup = renderToStaticMarkup(createElement(Home));

    expect(markup).toContain('href="/login?category=Fruits"');
    expect(markup).toContain('href="/login?category=Vegetables"');
    expect(markup).not.toContain('href="/products?category=');
  });

  it("routes authenticated category navigation to the Buyer dashboard", () => {
    authState.isAuthenticated = true;

    const markup = renderToStaticMarkup(createElement(Home));

    expect(markup).toContain('href="/buyer?category=Fruits"');
    expect(markup).toContain('href="/buyer?category=Vegetables"');
    expect(markup).toContain('href="/buyer"');
    expect(markup).toContain("Explore Products");
  });
});
