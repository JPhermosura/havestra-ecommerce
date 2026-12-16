import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "wouter";
import axios from "axios";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import {
  Calendar,
  ClipboardList,
  FileText,
  History,
  MessageSquare,
  Package,
  Store,
  TrendingUp,
  Truck,
  UserCheck,
  User,
  Users,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import DashboardStatCard from "@/components/DashboardStatCard";

type AdminDashboardResponse = {
  stats: {
    users: number;
    buyers: number;
    sellers: number;
    sellersPending: number;
    products: number;
    orders: number;
    totalSales: number;
    complaints: number;
    deliveriesActive: number;
  };
  recentActivity: Array<{ description: string; createdAt: string }>;
  recentTransactions?: Array<{
    orderId: string;
    totalAmount: number;
    paymentStatus: string;
    createdAt: string;
  }>;
};

export default function AdminDashboard() {
  const { user, logout } = useAuth();
  const [, navigate] = useLocation();
  const { data, isLoading, isError, refetch } =
    useQuery<AdminDashboardResponse>(
      ["adminDashboard"],
      async () => {
        const res = await axios.get("/api/admin/dashboard");
        return res.data;
      },
      { staleTime: 1000 * 60 * 2 }
    );

  const stats = data?.stats;

  const renderSummaryCards = () => {
    if (!stats) return null;
    const cards = [
      {
        label: "Total Users",
        value: stats.users,
        description: "All registered accounts",
        icon: Users,
        route: "/admin/users",
      },
      {
        label: "Total Buyers",
        value: stats.buyers,
        description: "Registered Buyer accounts",
        icon: User,
        route: "/admin/users?role=buyer",
      },
      {
        label: "Total Sellers",
        value: stats.sellers,
        description: "Registered Seller accounts",
        icon: Store,
        route: "/admin/users?role=seller",
      },
      {
        label: "Pending Seller Approvals",
        value: stats.sellersPending,
        description: "Awaiting admin review",
        icon: UserCheck,
        route: "/admin/sellers",
      },
      {
        label: "Total Products",
        value: stats.products,
        description: "Marketplace listings",
        icon: Package,
        route: "/admin/products",
      },
      {
        label: "Total Orders",
        value: stats.orders,
        description: "Orders across the marketplace",
        icon: ClipboardList,
        route: "/admin/orders",
      },
      {
        label: "Total Sales",
        value: `₱${stats.totalSales.toLocaleString()}`,
        description: "Completed marketplace sales",
        icon: TrendingUp,
        route: "/admin/reports",
      },
      {
        label: "Open Complaints",
        value: stats.complaints,
        description: "Requiring admin attention",
        icon: MessageSquare,
        route: "/admin/complaints",
      },
      {
        label: "Active Deliveries",
        value: stats.deliveriesActive,
        description: "Orders awaiting fulfillment or in transit",
        icon: Truck,
        route: "/admin/deliveries",
      },
    ];

    return (
      <section aria-labelledby="admin-overview-title" className="space-y-3">
        <h2
          id="admin-overview-title"
          className="text-lg font-semibold text-slate-900"
        >
          Platform overview
        </h2>
        <div className="dashboard-grid grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          {cards.map(card => (
            <DashboardStatCard
              key={card.label}
              title={card.label}
              value={card.value}
              description={card.description}
              icon={card.icon}
              href={card.route}
            />
          ))}
        </div>
      </section>
    );
  };

  const renderAdminPanels = () => (
    <section className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold text-slate-900">
          Platform management
        </h2>
        <p className="mt-1 text-sm text-slate-500">
          Registration, harvest, and audit tools not shown in the overview.
        </p>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
        {[
          {
            title: "Registrations",
            description: "Review new account records",
            icon: FileText,
            href: "/admin/registrations",
          },
          {
            title: "Harvest & Reservations",
            description: "Monitor harvest and reservations",
            icon: Calendar,
            href: "/admin/harvest",
          },
          {
            title: "Audit History",
            description: "Review administrative changes",
            icon: History,
            href: "/admin/audit",
          },
        ].map(card => {
          const Icon = card.icon;
          return (
          <Link
            key={card.title}
            href={card.href}
            className="dashboard-card dashboard-action-card min-h-24 justify-start sm:min-h-28"
          >
            <span className="flex items-center gap-3">
              <span
                aria-hidden="true"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-600 shadow-sm sm:h-10 sm:w-10"
              >
                <Icon
                  aria-hidden="true"
                  className="dashboard-card-icon h-4 w-4 text-white sm:h-5 sm:w-5"
                />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold leading-snug text-emerald-950 sm:text-base">
                  {card.title}
                </span>
                <span className="mt-2 block text-xs text-slate-500">
                  {card.description}
                </span>
              </span>
            </span>
          </Link>
          );
        })}
      </div>
    </section>
  );

  return (
    <div className="dashboard-surface relative isolate min-h-screen">
      <header className="sticky top-0 z-30 border-b border-emerald-100/80 bg-[#fffdf8]/90 shadow-sm backdrop-blur-xl">
        <div className="mx-auto max-w-7xl px-4 py-3 sm:px-6 sm:py-4 lg:px-8">
          <div className="flex items-center justify-between gap-2 sm:gap-6">
            <div className="flex min-w-0 items-center gap-2 sm:gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <div className="min-w-0">
                  <h1 className="text-lg font-bold text-emerald-900 sm:text-xl">
                    Havestra
                  </h1>
                  <p className="text-xs text-slate-500 sm:text-sm">
                    Admin dashboard
                  </p>
                </div>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2 sm:gap-3">
              {/* Admin account dropdown (buyer-style) */}
              {user && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      aria-label="Open account menu"
                      className="min-h-11 rounded-full bg-emerald-700 px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-800"
                    >
                      Account
                    </button>
                  </DropdownMenuTrigger>

                  <DropdownMenuContent
                    className="w-56 bg-white rounded-xl shadow-2xl border border-slate-100 overflow-hidden p-2"
                    align="end"
                  >
                    <DropdownMenuLabel className="px-3 py-2">
                      <div className="flex flex-col">
                        <span className="font-medium">{user?.name}</span>
                        <span className="text-xs text-slate-500 truncate">
                          {user?.email}
                        </span>
                      </div>
                    </DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onClick={() => navigate("/admin/settings")}
                    >
                      My Profile
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onClick={() => {
                        logout();
                        navigate("/login");
                      }}
                    >
                      Logout
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          </div>
        </div>
      </header>

      <main className="relative z-10 mx-auto max-w-7xl space-y-6 px-4 py-6 sm:space-y-8 sm:px-6 sm:py-8 lg:px-8">
        {isLoading ? (
          <div
            role="status"
            className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-slate-600"
          >
            Loading admin dashboard...
          </div>
        ) : isError || !data ? (
          <div
            role="alert"
            className="rounded-2xl border border-red-200 bg-white p-8 text-center"
          >
            <p className="font-medium text-red-700">
              Dashboard data could not be loaded.
            </p>
            <p className="mt-1 text-sm text-slate-500">
              Your counts and activity are unavailable; no placeholder totals
              are shown.
            </p>
            <Button
              className="mt-4"
              variant="outline"
              onClick={() => void refetch()}
            >
              Try again
            </Button>
          </div>
        ) : (
          <>
            {renderSummaryCards()}
            {renderAdminPanels()}
          </>
        )}

        {data && (
          <section className="space-y-4">
            <div>
              <h2 className="text-xl font-semibold text-slate-900">
                Platform activity
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                Recent administrative actions.
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {(data?.recentActivity || []).length === 0 ? (
                <div className="dashboard-card bg-white p-6 text-center text-slate-500">
                  No recent activity
                </div>
              ) : (
                (data?.recentActivity || []).map((a, idx) => (
                  <div
                    key={idx}
                    className="dashboard-card break-words bg-white p-4"
                  >
                    {a.description || JSON.stringify(a)}
                  </div>
                ))
              )}
            </div>
          </section>
        )}
        {data && (
          <section className="dashboard-card space-y-4 bg-white p-4 sm:p-6">
            <div>
              <h2 className="text-xl font-semibold text-slate-900">
                Recent transactions
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                The latest orders and payment statuses from the marketplace.
              </p>
            </div>
            {(data.recentTransactions || []).length === 0 ? (
              <p className="rounded-xl bg-[#F7F9F5] p-4 text-sm text-slate-500">
                No transactions have been recorded yet.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {data.recentTransactions?.map(transaction => (
                  <div
                    key={transaction.orderId}
                    className="flex flex-col gap-2 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-slate-900">
                        {transaction.orderId}
                      </p>
                      <p className="text-sm text-slate-500">
                        {new Date(transaction.createdAt).toLocaleDateString()}
                      </p>
                    </div>
                    <div className="flex items-center justify-between gap-4 sm:justify-end">
                      <span className="font-semibold text-[#16834A]">
                        ₱{transaction.totalAmount.toLocaleString()}
                      </span>
                      <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium capitalize text-[#16834A]">
                        {transaction.paymentStatus}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
