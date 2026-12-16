import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-query", () => ({
  useQuery: (queryKey: unknown[]) => ({
    data:
      queryKey[0] === "sellerVerificationStatus"
        ? { status: "verified", retryAllowed: false }
        : {
            stats: {
              totalProducts: 2,
              totalOrders: 4,
              pendingOrders: 2,
              inTransitOrders: 0,
              deliveredOrders: 2,
              cancelledOrders: 0,
              totalSales: 166,
              totalReviews: 3,
              activeDeliveries: 0,
            },
            revenueHistory: [],
            orderStatusSummary: [],
            customerMetrics: {
              totalCustomers: 0,
              repeatCustomers: 0,
              newCustomers: 0,
              averageOrderValue: 0,
              averageRating: 0,
              reviewCount: 0,
            },
            productPerformance: [],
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
    useLocation: () => ["/seller/dashboard", vi.fn()],
  };
});

vi.mock("axios", () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
    isAxiosError: () => false,
  },
}));

vi.mock("sonner", () => ({
  Toaster: () => createElement("div", { "data-testid": "sonner-toaster" }),
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: {
      id: "seller-id",
      role: "seller",
      name: "Demo Seller",
      email: "seller@example.test",
    },
    logout: vi.fn(),
  }),
}));

vi.mock("@/components/BrandWatermark", () => ({ default: () => null }));
vi.mock("@/components/BrandMark", () => ({ default: () => null }));
vi.mock("@/components/VerificationStatusBanner", () => ({
  default: () => null,
}));
vi.mock("@/pages/Profile", () => ({ default: () => null }));
vi.mock("@/components/ui/dropdown-menu", async () => {
  const { createElement } = await import("react");
  const wrapper = (tag: string) =>
    ({ children, ...props }: { children?: ReactNode; [key: string]: unknown }) =>
      createElement(tag, props, children);
  const trigger = ({ children }: { children?: ReactNode }) =>
    createElement("div", null, children);
  return {
    DropdownMenu: wrapper("div"),
    DropdownMenuTrigger: trigger,
    DropdownMenuContent: wrapper("div"),
    DropdownMenuLabel: wrapper("div"),
    DropdownMenuSeparator: () => null,
    DropdownMenuItem: wrapper("button"),
  };
});
vi.mock("@/components/ui/alert-dialog", async () => {
  return {
    AlertDialog: () => null,
    AlertDialogContent: () => null,
    AlertDialogHeader: () => null,
    AlertDialogTitle: () => null,
    AlertDialogDescription: () => null,
    AlertDialogAction: () => null,
    AlertDialogCancel: () => null,
    AlertDialogFooter: () => null,
  };
});

import ModernSellerDashboard from "./ModernSellerDashboard.js";

describe("ModernSellerDashboard", () => {
  it("renders Buyer-style dashboard icons without a duplicate toast host", () => {
    const markup = renderToStaticMarkup(
      createElement(ModernSellerDashboard)
    );

    expect(markup).toContain("lucide-package");
    expect(markup).toContain("lucide-plus");
    expect(markup).toContain("dashboard-card-icon");
    expect(markup).toContain("Total Products");
    expect(markup).toContain("Manage Deliveries");
    expect(markup).not.toContain("sonner-toaster");
  });

  it("keeps statistics and quick actions as styled icon cards", () => {
    const markup = renderToStaticMarkup(
      createElement(ModernSellerDashboard)
    );

    expect(markup).toContain("bg-gradient-to-br from-white to-emerald-50");
    expect(markup).toContain("rounded-2xl");
    expect(markup).toContain("border border-emerald-100");
    expect(markup).toContain("dashboard-action-card");
    expect(markup).toContain(
      "text-sm font-semibold leading-snug text-emerald-950 sm:text-base"
    );
    expect(markup).toContain("Manage Deliveries");
    expect(markup).toContain("Track shipment progress");
    expect(markup).toContain("shadow-sm");
  });
});
