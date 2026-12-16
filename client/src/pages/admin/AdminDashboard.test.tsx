import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({
    data: {
      stats: {
        users: 3,
        buyers: 1,
        sellers: 1,
        sellersPending: 1,
        products: 0,
        orders: 0,
        totalSales: 0,
        complaints: 0,
        deliveriesActive: 0,
      },
      recentActivity: [],
      recentTransactions: [],
    },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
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
    useLocation: () => ["/admin", vi.fn()],
  };
});

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: { name: "Admin", email: "admin@example.test" },
    logout: vi.fn(),
  }),
}));

vi.mock("@/components/BrandWatermark", () => ({ default: () => null }));
vi.mock("@/components/BrandMark", () => ({ default: () => null }));
vi.mock("@/components/ui/dropdown-menu", async () => {
  const { createElement } = await import("react");
  const wrapper = (tag: string) =>
    ({ children, ...props }: { children?: ReactNode; [key: string]: unknown }) =>
      createElement(tag, props, children);
  const trigger = ({ children }: { children?: ReactNode }) =>
    createElement("div", {}, children);
  return {
    DropdownMenu: wrapper("div"),
    DropdownMenuTrigger: trigger,
    DropdownMenuContent: wrapper("div"),
    DropdownMenuLabel: wrapper("div"),
    DropdownMenuSeparator: () => null,
    DropdownMenuItem: wrapper("button"),
  };
});

vi.mock("axios", () => ({
  default: { get: vi.fn() },
}));

import AdminDashboard from "./AdminDashboard.js";

describe("AdminDashboard navigation", () => {
  it("renders dashboard metrics and management links with role-appropriate icons", () => {
    const markup = renderToStaticMarkup(createElement(AdminDashboard));

    expect(markup).toContain("lucide-users");
    expect(markup).toContain("lucide-file-text");
    expect(markup).toContain("dashboard-card-icon");
    expect(markup).toContain("Total Sellers");
    expect(markup).toContain("Pending Seller Approvals");
    expect(markup).toContain("Harvest &amp; Reservations");
    expect(markup).toContain("dashboard-action-card");
    expect(markup).toContain("bg-gradient-to-br from-white to-emerald-50");
    expect(markup).toContain("rounded-2xl");
    expect(markup).toContain("border border-emerald-100");
    expect(markup).toContain("shadow-sm");
    expect(markup).toContain("text-xs font-medium text-emerald-700 sm:text-sm");
    expect(markup).toContain("text-xl font-bold text-emerald-950 sm:text-2xl");
    expect(markup).toContain("All registered accounts");
    expect(markup).toContain("Orders awaiting fulfillment or in transit");
  });

  it("links Total Users to the complete account list and avoids duplicate management shortcuts", () => {
    const markup = renderToStaticMarkup(createElement(AdminDashboard));
    const links = Array.from(
      markup.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)
    ).map(([, attributes, content]) => ({
      href: attributes.match(/href="([^"]+)"/)?.[1],
      content,
    }));
    const userCountLink = links.find(
      link =>
        link.href === "/admin/users" &&
        link.content.includes("Total Users")
    );
    const managementLinks = links.filter(link =>
      link.href?.startsWith("/admin/")
    );

    expect(userCountLink?.content).toContain(">3</p>");
    expect(
      links.filter(link => link.href?.startsWith("/admin/users"))
    ).toHaveLength(3);
    expect(
      links.find(link => link.content.includes("Total Buyers"))?.href
    ).toBe("/admin/users?role=buyer");
    expect(
      links.find(link => link.content.includes("Total Sellers"))?.href
    ).toBe("/admin/users?role=seller");
    expect(managementLinks.filter(link => link.href === "/admin/products"))
      .toHaveLength(1);
    expect(managementLinks.filter(link => link.href === "/admin/orders"))
      .toHaveLength(1);
    expect(managementLinks.filter(link => link.href === "/admin/reports"))
      .toHaveLength(1);
    expect(managementLinks.some(link => link.href === "/admin/registrations"))
      .toBe(true);
    expect(managementLinks.some(link => link.href === "/admin/harvest")).toBe(
      true
    );
    expect(managementLinks.some(link => link.href === "/admin/audit")).toBe(
      true
    );
  });
});
