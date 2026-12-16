import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const navigationCounts = vi.hoisted(() => ({
  totalItems: 0,
  unreadCount: 0,
  notifications: [] as { _id: string; readAt: string | null }[],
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
    useLocation: () => ["/buyer", vi.fn()],
  };
});

vi.mock("@/contexts/CartContext", () => ({
  useCart: () => ({ totalItems: navigationCounts.totalItems }),
}));

vi.mock("@/hooks/useNotifications", () => ({
  useNotifications: () => ({
    unreadCount: navigationCounts.unreadCount,
    notifications: navigationCounts.notifications,
  }),
}));

import BuyerBottomNavigation, {
  BuyerDesktopNavigation,
  buyerNavigationItems,
} from "./BuyerBottomNavigation.js";

describe("BuyerBottomNavigation", () => {
  beforeEach(() => {
    navigationCounts.totalItems = 0;
    navigationCounts.unreadCount = 0;
    navigationCounts.notifications = [];
  });

  it("renders the five supported mobile destinations as centered icon links", () => {
    const markup = renderToStaticMarkup(
      createElement(BuyerBottomNavigation)
    );
    const links = Array.from(
      markup.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)
    );
    const hrefs = links.map(([, attributes]) =>
      attributes.match(/href="([^"]+)"/)?.[1]
    );
    const labels = links.map(([, attributes]) =>
      attributes.match(/aria-label="([^"]+)"/)?.[1]
    );

    expect(markup).toContain("grid-cols-5");
    expect(markup).toContain("md:hidden");
    expect(markup).toContain("items-center justify-center");
    expect(markup).toContain("min-w-0 w-full");
    expect(hrefs).toEqual([
      "/buyer",
      "/buyer/notifications",
      "/reservations",
      "/cart",
      "/buyer/profile",
    ]);
    expect(labels).toEqual([
      "Home",
      "Notifications",
      "My Reservations",
      "Cart",
      "Profile",
    ]);
    expect(
      links.every(([, , content]) => {
        const visibleText = content.replace(/<[^>]*>/g, "").trim();
        return content.includes("<svg") && visibleText === "";
      })
    ).toBe(true);
    expect(new Set(buyerNavigationItems.map(item => item.href)).size).toBe(
      buyerNavigationItems.length
    );
    expect(buyerNavigationItems.some(item => item.label === "Logout")).toBe(
      false
    );
    expect(hrefs).not.toContain("/products");
    expect(hrefs).not.toContain("/wishlist");
    expect(markup).not.toContain('aria-label="Cart, 0 items"');
    expect(markup).not.toContain('aria-label="Notifications, 0 unread"');
    expect(markup).not.toContain("bg-[#16834A]");
    expect(markup).not.toContain("bg-rose-600");
  });

  it("preserves the desktop navigation with the same unique destinations", () => {
    const markup = renderToStaticMarkup(
      createElement(BuyerDesktopNavigation)
    );
    const links = Array.from(
      markup.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)
    );
    const hrefs = links.map(([, attributes]) =>
      attributes.match(/href="([^"]+)"/)?.[1]
    );

    expect(markup).toContain("md:block");
    expect(hrefs).toEqual(buyerNavigationItems.map(item => item.href));
    expect(new Set(hrefs).size).toBe(buyerNavigationItems.length);
    expect(markup).not.toContain("Shop Products");
    expect(markup).not.toContain("Wishlist");
    for (const [label, href] of [
      ["My Reservations", "/reservations"],
      ["Cart", "/cart"],
    ]) {
      const link = links.find(([, attributes]) =>
        attributes.includes(`href="${href}"`)
      );
      expect(link?.[2]).toContain("<svg");
      expect(link?.[2]).toContain(label);
    }
  });

  it("shows account-state cart and unread counts on desktop and mobile", () => {
    navigationCounts.totalItems = 4;
    navigationCounts.unreadCount = 2;

    const markups = [
      renderToStaticMarkup(createElement(BuyerDesktopNavigation)),
      renderToStaticMarkup(createElement(BuyerBottomNavigation)),
    ];

    for (const markup of markups) {
      expect(markup).toContain('aria-label="Cart, 4 items"');
      expect(markup).toContain('aria-label="Notifications, 2 unread"');
      expect(markup).toContain(">4</span>");
      expect(markup).toContain(">2</span>");
    }
  });

  it("caps displayed badge values without changing accessible exact counts", () => {
    navigationCounts.totalItems = 120;
    navigationCounts.unreadCount = 101;

    const markup = renderToStaticMarkup(
      createElement(BuyerDesktopNavigation)
    );

    expect(markup).toContain('aria-label="Cart, 120 items"');
    expect(markup).toContain('aria-label="Notifications, 101 unread"');
    expect(markup.match(/>99\+<\/span>/g)).toHaveLength(2);
  });

  it("uses the unread count once instead of counting notification records", () => {
    navigationCounts.unreadCount = 1;
    navigationCounts.notifications = [
      { _id: "same-notification", readAt: null },
      { _id: "same-notification", readAt: null },
    ];

    const markup = renderToStaticMarkup(
      createElement(BuyerDesktopNavigation)
    );
    const notificationsLink = Array.from(
      markup.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)
    ).find(([, attributes]) =>
      attributes.includes('href="/buyer/notifications"')
    );

    expect(notificationsLink?.[1]).toContain(
      'aria-label="Notifications, 1 unread"'
    );
    expect(notificationsLink?.[2].match(/>1<\/span>/g)).toHaveLength(1);
  });
});
