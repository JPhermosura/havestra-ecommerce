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
    useLocation: () => ["/seller/dashboard", vi.fn()],
  };
});

import RoleBottomNavigation, {
  adminNavigationItems,
  getRoleNavigationItems,
  isRoleNavigationItemActive,
  sellerNavigationItems,
} from "./RoleBottomNavigation.js";

describe("RoleBottomNavigation", () => {
  it.each([
    ["seller", sellerNavigationItems, "Seller navigation"],
    ["admin", adminNavigationItems, "Admin navigation"],
  ] as const)(
    "renders unique %s mobile destinations without a drawer",
    (role, items, label) => {
      const markup = renderToStaticMarkup(
        createElement(RoleBottomNavigation, { role })
      );
      const links = Array.from(markup.matchAll(/<a\b([^>]*)>/g));
      const hrefs = links.map(
        ([, attributes]) => attributes.match(/href="([^"]+)"/)?.[1]
      );

      expect(markup).toContain(`aria-label="${label}"`);
      expect(markup).toContain("lg:hidden");
      expect(markup).not.toContain("Open menu");
      expect(markup).not.toContain("<svg");
      for (const item of items) expect(markup).toContain(item.label);
      expect(items.map(({ label, href }) => [label, href])).toEqual(
        role === "seller"
          ? [
              ["Dashboard", "/seller/dashboard"],
              ["Products", "/seller/products"],
              ["Orders", "/seller/orders"],
              ["Reservations", "/seller/reservations"],
              ["Reviews", "/seller/reviews"],
            ]
          : [
              ["Dashboard", "/admin"],
              ["Registrations", "/admin/registrations"],
              ["Approvals", "/admin/sellers"],
              ["Users", "/admin/users"],
              ["Products", "/admin/products"],
            ]
      );
      expect(hrefs).toEqual(items.map(item => item.href));
      expect(new Set(hrefs).size).toBe(items.length);
      expect(getRoleNavigationItems(role)).toEqual(items);
    }
  );

  it("marks the matching section active without matching unrelated paths", () => {
    expect(
      isRoleNavigationItemActive(
        "/seller/products",
        "/seller/products?status=active",
        "seller"
      )
    ).toBe(true);
    expect(
      isRoleNavigationItemActive("/seller/products", "/seller/orders", "seller")
    ).toBe(false);
    expect(isRoleNavigationItemActive("/admin", "/admin/users", "admin")).toBe(
      false
    );
  });
});
