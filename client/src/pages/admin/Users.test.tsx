import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({
    data: {
      users: [
        {
          _id: "buyer-1",
          name: "QA Buyer",
          phone: "09111111111",
          role: "buyer",
        },
        {
          _id: "seller-1",
          name: "QA Seller",
          phone: "09111111112",
          role: "seller",
          isSuspended: true,
        },
        {
          _id: "admin-1",
          name: "QA Admin",
          phone: "09111111113",
          role: "admin",
        },
      ],
      total: 3,
    },
    isLoading: false,
    isFetching: false,
  }),
  useMutation: () => ({ mutate: vi.fn() }),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));

vi.mock("wouter", () => ({
  useSearch: () => "",
}));

vi.mock("axios", () => ({
  default: { get: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn() },
}));

import AdminUsers from "./Users.js";

describe("AdminUsers", () => {
  it("renders all roles, account status, and protects Admin actions", () => {
    const markup = renderToStaticMarkup(createElement(AdminUsers));
    const adminRow = Array.from(
      markup.matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr>/g)
    ).find(([row]) => row.includes("QA Admin"))?.[0];

    expect(markup).toContain("Showing 3 of 3 users");
    expect(markup).toContain("QA Buyer");
    expect(markup).toContain("QA Seller");
    expect(markup).toContain("QA Admin");
    expect(markup).toContain('value="admin">Admin</option>');
    expect(markup).toContain("Suspended");
    expect(adminRow).toContain("Protected account");
    expect(adminRow).not.toContain(">Delete<");
    expect(adminRow).not.toContain(">Suspend<");
  });
});
