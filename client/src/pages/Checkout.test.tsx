import { createElement, type InputHTMLAttributes } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("wouter", () => ({
  useLocation: () => ["/checkout", vi.fn()],
}));

vi.mock("axios", () => ({
  default: { post: vi.fn() },
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/contexts/CartContext", () => ({
  useCart: () => ({
    items: [
      {
        id: "product-1",
        title: "Synthetic produce",
        price: 10,
        quantity: 1,
      },
    ],
    totalPrice: 10,
    clearCart: vi.fn(),
  }),
}));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: {
      id: "buyer-1",
      name: "Synthetic Buyer",
      phone: "09123456789",
    },
    updateProfile: vi.fn(),
  }),
}));

vi.mock("@/components/ui/input", async () => {
  const React = await import("react");
  return {
    Input: (props: InputHTMLAttributes<HTMLInputElement>) =>
      React.createElement("input", props),
  };
});

vi.mock("@/components/ui/button", async () => {
  const React = await import("react");
  return {
    Button: ({
      children,
      ...props
    }: React.ButtonHTMLAttributes<HTMLButtonElement>) =>
      React.createElement("button", props, children),
  };
});

vi.mock("@/components/OrderSummary", () => ({
  default: () => null,
}));

import Checkout from "./Checkout.js";

describe("Checkout shipping form", () => {
  it("does not ask for email and keeps required delivery contact/address fields", () => {
    const markup = renderToStaticMarkup(createElement(Checkout));

    expect(markup).not.toContain('name="email"');
    expect(markup).not.toContain("Email *");
    expect(markup).toContain("Full Name *");
    expect(markup).toContain("Phone Number");
    expect(markup).toContain("Street Address *");
    expect(markup).toContain("City *");
    expect(markup).toContain("Country *");
    expect(markup).toContain("ZIP Code *");
  });
});
