import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Product } from "@/services/productService";

vi.mock("wouter", async () => {
  const { createElement } = await import("react");
  return {
    Link: ({
      href,
      children,
    }: {
      href: string;
      children: ReactNode;
    }) => createElement("a", { href }, children),
    useLocation: () => ["/buyer", vi.fn()],
  };
});

vi.mock("@/contexts/CartContext", () => ({
  useCart: () => ({ addToCart: vi.fn() }),
}));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ isAuthenticated: true }),
}));

vi.mock("@/components/ui/button", async () => {
  const { createElement } = await import("react");
  return {
    Button: ({
      children,
      ...props
    }: {
      children: ReactNode;
      [key: string]: unknown;
    }) => createElement("button", props, children),
  };
});

vi.mock("@/lib/utils", () => ({
  resolveProductImageUrl: () => "/product-image.jpg",
  placeholderImage: "/placeholder.jpg",
}));

import ProductCard from "./ProductCard.js";

const product: Product = {
  id: "product-1",
  title: "Synthetic apples",
  price: 120,
  image: "/product-image.jpg",
  category: "Fruits",
  rating: 4.5,
  reviews: 3,
  description: "Synthetic test product",
  stock: 12,
  farmerId: "seller-1",
  farmerName: "Synthetic seller",
  farmLocation: "QA farm",
  availability: "available",
};

describe("ProductCard", () => {
  it("keeps direct add-to-cart actions without rendering Wishlist controls", () => {
    const markup = renderToStaticMarkup(
      createElement(ProductCard, { product })
    );

    expect(markup).toContain('href="/product/product-1"');
    expect(markup).toContain('aria-label="Add Synthetic apples to cart"');
    expect(markup).toContain("Add to Cart");
    expect(markup.match(/<button\b/g)).toHaveLength(2);
    expect(markup).not.toContain("Wishlist");
  });
});
