import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const dashboardState = vi.hoisted(() => ({
  products: [] as Array<Record<string, unknown>>,
}));

vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({
    data: {
      stats: {
        totalOrders: 0,
        pendingOrders: 0,
        inTransitOrders: 0,
        totalSpent: 0,
      },
      featuredProducts: dashboardState.products,
      recommendedProducts: dashboardState.products,
    },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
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

vi.mock("axios", () => ({
  default: { get: vi.fn(), delete: vi.fn() },
}));

vi.mock("sonner", () => ({
  Toaster: () => createElement("div", { "data-testid": "sonner-toaster" }),
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/contexts/CartContext", () => ({
  useCart: () => ({ addToCart: vi.fn() }),
}));

vi.mock("@/components/BrandWatermark", () => ({
  default: () => null,
}));

import BuyerDashboard from "./BuyerDashboard.js";

describe("BuyerDashboard recommendations", () => {
  beforeEach(() => {
    dashboardState.products = [];
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("omits the recommendations section when the API has no products", () => {
    const markup = renderToStaticMarkup(createElement(BuyerDashboard));

    expect(markup).not.toContain("Fresh picks to explore");
    expect(markup).not.toContain("Recommended for you");
    expect(markup).not.toContain("No products available yet.");
  });

  it("keeps product recommendations visible when products exist", () => {
    dashboardState.products = [
      {
        _id: "product-1",
        name: "Tomato",
        price: 10,
        image: "/tomato.jpg",
        category: "Vegetables",
        stock: 5,
      },
    ];

    const markup = renderToStaticMarkup(createElement(BuyerDashboard));

    expect(markup).toContain("Fresh picks to explore");
    expect(markup).toContain("Tomato");
  });

  it("filters Buyer recommendations using a supported category query", () => {
    vi.stubGlobal("window", { location: { search: "?category=Fruits" } });
    dashboardState.products = [
      {
        _id: "fruit-1",
        name: "QA Guava",
        price: 10,
        image: "/guava.jpg",
        category: "Fruits",
        stock: 5,
      },
      {
        _id: "vegetable-1",
        name: "QA Onion",
        price: 10,
        image: "/onion.jpg",
        category: "Vegetables",
        stock: 5,
      },
    ];

    const markup = renderToStaticMarkup(createElement(BuyerDashboard));

    expect(markup).toContain("Showing Fruits");
    expect(markup).toContain("QA Guava");
    expect(markup).not.toContain("QA Onion");
    expect(markup).toContain("Show all products");
  });

  it("uses an orders icon for the Total Orders summary", () => {
    const markup = renderToStaticMarkup(createElement(BuyerDashboard));

    expect(markup).toContain("lucide-clipboard-list");
  });

  it("does not mount a duplicate toast host", () => {
    const markup = renderToStaticMarkup(createElement(BuyerDashboard));

    expect(markup).not.toContain("sonner-toaster");
  });
});
