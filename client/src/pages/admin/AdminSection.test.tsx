import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const sectionState = vi.hoisted(() => ({ location: "/admin/products" }));

vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({
    data: {
      users: [],
      products: [],
      orders: [],
      complaints: [],
      total: 0,
    },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useMutation: () => ({ mutate: vi.fn(), isLoading: false }),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));

vi.mock("wouter", () => ({
  useLocation: () => [sectionState.location, vi.fn()],
  useSearch: () => "",
}));

vi.mock("axios", () => ({
  default: {
    get: vi.fn(),
    put: vi.fn(),
    delete: vi.fn(),
    isAxiosError: () => false,
  },
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/components/BackIconButton", async () => {
  const { createElement } = await import("react");
  return {
    default: ({
      label,
      ...props
    }: {
      label: string;
      [key: string]: unknown;
    }) => createElement("button", props, label),
  };
});

vi.mock("./AdminVerificationPanel", () => ({ default: () => null }));

import AdminSection from "./AdminSection.js";

describe("AdminSection page headings", () => {
  it.each([
    ["/admin/users", "User Management"],
    ["/admin/sellers", "Seller Approvals"],
    ["/admin/products", "Product Management"],
    ["/admin/orders", "Order Management"],
    ["/admin/deliveries", "Active Deliveries"],
    ["/admin/complaints", "Complaints & Disputes"],
  ])("renders one page heading for %s", (location, title) => {
    sectionState.location = location;
    const markup = renderToStaticMarkup(createElement(AdminSection));
    const headings = Array.from(
      markup.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/g),
      ([, content]) =>
        content.replace(/<[^>]*>/g, "").replace(/&amp;/g, "&").trim()
    );

    expect(headings).toEqual([title]);
  });
});
