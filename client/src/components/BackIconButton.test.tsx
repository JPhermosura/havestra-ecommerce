import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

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

import BackIconButton from "./BackIconButton.js";

describe("BackIconButton", () => {
  it("renders a labeled arrow link at its original destination", () => {
    const markup = renderToStaticMarkup(
      createElement(BackIconButton, {
        href: "/orders",
        label: "Back to orders",
      })
    );

    expect(markup).toContain('<a href="/orders"');
    expect(markup).toContain('aria-label="Back to orders"');
    expect(markup).toContain('title="Back to orders"');
    expect(markup).toContain("h-11 w-11");
    expect(markup).toContain("role-back-arrow");
    expect(markup).toContain("lucide-arrow-left");
    expect(markup).toContain('aria-hidden="true"');
    expect(markup).not.toContain(">Back to orders<");
  });

  it("renders callback back actions as accessible arrow buttons", () => {
    const markup = renderToStaticMarkup(
      createElement(BackIconButton, {
        onClick: vi.fn(),
        label: "Previous step",
      })
    );

    expect(markup).toContain("<button");
    expect(markup).toContain('aria-label="Previous step"');
    expect(markup).toContain('type="button"');
    expect(markup).toContain("h-11 w-11");
    expect(markup).toContain("role-back-arrow");
    expect(markup).not.toContain(">Previous step<");
  });

  it("keeps the Back target large enough for touch interaction", () => {
    const markup = renderToStaticMarkup(
      createElement(BackIconButton, {
        href: "/admin",
        label: "Back to Admin Dashboard",
      })
    );

    expect(markup).toContain('href="/admin"');
    expect(markup).toContain("h-11 w-11");
  });
});
