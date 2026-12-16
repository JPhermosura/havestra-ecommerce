import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/contexts/CartContext", () => ({
  useCart: () => ({
    items: [
      {
        id: "qa-onion",
        title: "QA Demo Onion",
        price: 38,
        quantity: 1,
        image: "",
        category: "Vegetables",
      },
    ],
    removeFromCart: vi.fn(),
    updateQuantity: vi.fn(),
    totalPrice: 38,
    clearCart: vi.fn(),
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
    useLocation: () => ["/cart", vi.fn()],
  };
});

import Cart from "./Cart.js";

describe("Cart quantity controls", () => {
  it("labels icon buttons for assistive technology while retaining Buyer icons", () => {
    const markup = renderToStaticMarkup(createElement(Cart));

    expect(markup).toContain('aria-label="Decrease quantity of QA Demo Onion"');
    expect(markup).toContain('aria-label="Increase quantity of QA Demo Onion"');
    expect(markup).toContain('aria-label="Remove QA Demo Onion from cart"');
    expect(markup).toContain("lucide-minus");
    expect(markup).toContain("lucide-plus");
    expect((markup.match(/<svg\b/g) ?? []).length).toBeGreaterThanOrEqual(3);
  });

  it("omits the removed shipping and returns promotional copy", () => {
    const markup = renderToStaticMarkup(createElement(Cart));

    expect(markup).not.toContain("Free shipping");
    expect(markup).not.toContain("30-day returns");
    expect(markup).not.toContain("Secure Checkout");
  });
});
