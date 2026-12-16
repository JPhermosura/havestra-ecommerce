import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const authState = vi.hoisted(() => ({ role: "buyer" as string | null }));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: authState.role ? { role: authState.role } : null,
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
  };
});

vi.mock("@/components/BrandMark", () => ({ default: () => null }));

import Footer from "./Footer.js";

describe("Footer product discovery links", () => {
  it("omits the Shop Products section for Buyers", () => {
    authState.role = "buyer";

    const markup = renderToStaticMarkup(createElement(Footer));

    expect(markup).not.toContain("Explore Havestra");
    expect(markup).not.toContain("Shop all produce");
    expect(markup).not.toContain('href="/products');
  });

  it("keeps product links available to non-Buyer visitors", () => {
    authState.role = null;

    const markup = renderToStaticMarkup(createElement(Footer));

    expect(markup).toContain("Explore Havestra");
    expect(markup).toContain("Shop all produce");
    expect(markup).toContain('href="/products"');
  });
});
