import {
  Bell,
  Home,
  ShoppingCart,
  User,
} from "lucide-react";
import { Link, useLocation } from "wouter";
import { useCart } from "@/contexts/CartContext";
import { useNotifications } from "@/hooks/useNotifications";
import CalendarCheckIcon from "@/components/CalendarCheckIcon";

type BadgeKind = "cart" | "notifications";

function getNavigationCount(
  label: string,
  totalItems: number,
  unreadCount: number
) {
  if (label === "Cart") return totalItems;
  if (label === "Notifications") return unreadCount;
  return 0;
}

function getNavigationAriaLabel(label: string, count: number) {
  if (label === "Cart" && count > 0) {
    return `Cart, ${count} ${count === 1 ? "item" : "items"}`;
  }
  if (label === "Notifications" && count > 0) {
    return `Notifications, ${count} unread`;
  }
  return label;
}

function NavigationCountBadge({
  count,
  kind,
}: {
  count: number;
  kind: BadgeKind;
}) {
  if (count <= 0) return null;

  return (
    <span
      aria-hidden="true"
      className={`absolute -right-2 -top-2 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[9px] font-bold text-white ${
        kind === "cart" ? "bg-[#16834A]" : "bg-rose-600"
      }`}
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}

export const buyerNavigationItems = [
  { label: "Home", href: "/buyer", icon: Home },
  { label: "Notifications", href: "/buyer/notifications", icon: Bell },
  { label: "My Reservations", href: "/reservations", icon: CalendarCheckIcon },
  { label: "Cart", href: "/cart", icon: ShoppingCart },
  { label: "Profile", href: "/buyer/profile", icon: User },
];

export function isBuyerNavigationItemActive(href: string, location: string) {
  if (href === "/buyer") {
    return location === "/buyer" || location.startsWith("/buyer/delivery");
  }
  if (href === "/buyer/notifications")
    return location.startsWith("/buyer/notifications");
  if (href === "/reservations") return location.startsWith("/reservations");
  if (href === "/cart")
    return location.startsWith("/cart") || location.startsWith("/checkout");
  return location.startsWith("/buyer/profile") || location === "/profile";
}

export function BuyerDesktopNavigation() {
  const [location] = useLocation();
  const { totalItems } = useCart();
  const { unreadCount } = useNotifications();

  return (
    <nav
      aria-label="Buyer navigation"
      className="hidden border-b border-emerald-100 bg-white/95 px-4 shadow-sm md:block"
    >
      <div className="mx-auto flex min-h-14 max-w-7xl flex-wrap items-center justify-center gap-2 py-1">
        {buyerNavigationItems.map(({ label, href, icon: Icon }) => {
          const isActive = isBuyerNavigationItemActive(href, location);
          const count = getNavigationCount(label, totalItems, unreadCount);
          const badgeKind: BadgeKind =
            label === "Cart" ? "cart" : "notifications";

          return (
            <Link
              key={label}
              href={href}
              aria-label={getNavigationAriaLabel(label, count)}
              aria-current={isActive ? "page" : undefined}
              className={`inline-flex min-h-11 items-center gap-2 rounded-xl px-4 text-sm font-medium transition-colors ${
                isActive
                  ? "bg-emerald-100 text-emerald-900"
                  : "text-slate-600 hover:bg-emerald-50 hover:text-emerald-900"
              }`}
            >
              <span className="relative inline-flex">
                <Icon size={18} aria-hidden="true" />
                <NavigationCountBadge count={count} kind={badgeKind} />
              </span>
              <span>{label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

export default function BuyerBottomNavigation() {
  const [location] = useLocation();
  const { totalItems } = useCart();
  const { unreadCount } = useNotifications();

  return (
    <nav
      aria-label="Buyer navigation"
      className="fixed inset-x-0 bottom-0 z-50 border-t border-emerald-100 bg-white/95 px-2 pt-2 shadow-[0_-8px_24px_rgba(15,23,42,0.08)] backdrop-blur-xl md:hidden"
      style={{ paddingBottom: "max(0.5rem, env(safe-area-inset-bottom))" }}
    >
      <div className="mx-auto grid w-full max-w-md grid-cols-5">
        {buyerNavigationItems.map(({ label, href, icon: Icon }) => {
          const isActive = isBuyerNavigationItemActive(href, location);
          const count = getNavigationCount(label, totalItems, unreadCount);
          const badgeKind: BadgeKind =
            label === "Cart" ? "cart" : "notifications";

          return (
            <Link
              key={label}
              href={href}
              aria-label={getNavigationAriaLabel(label, count)}
              title={label}
              aria-current={isActive ? "page" : undefined}
              className={`relative flex min-h-12 min-w-0 w-full items-center justify-center rounded-xl transition-colors ${
                isActive
                  ? "text-[#16834A]"
                  : "text-slate-500 hover:bg-emerald-50 hover:text-[#16834A]"
              }`}
            >
              <span className="relative">
                <Icon
                  size={20}
                  strokeWidth={isActive ? 2.5 : 2}
                  aria-hidden="true"
                />
                <NavigationCountBadge count={count} kind={badgeKind} />
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
