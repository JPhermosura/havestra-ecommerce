import { Link, useLocation } from "wouter";

export type MobileNavigationRole = "seller" | "admin";

export const sellerNavigationItems = [
  { label: "Dashboard", href: "/seller/dashboard" },
  { label: "Products", href: "/seller/products" },
  { label: "Orders", href: "/seller/orders" },
  { label: "Reservations", href: "/seller/reservations" },
  { label: "Reviews", href: "/seller/reviews" },
];

export const adminNavigationItems = [
  { label: "Dashboard", href: "/admin" },
  { label: "Registrations", href: "/admin/registrations" },
  { label: "Approvals", href: "/admin/sellers" },
  { label: "Users", href: "/admin/users" },
  { label: "Products", href: "/admin/products" },
];

export function getRoleNavigationItems(role: MobileNavigationRole) {
  return role === "seller" ? sellerNavigationItems : adminNavigationItems;
}

export function isRoleNavigationItemActive(
  href: string,
  location: string,
  role: MobileNavigationRole
) {
  const currentPath = location.split("?")[0];
  const dashboardPath = role === "seller" ? "/seller" : "/admin";
  if (href === dashboardPath || href === `${dashboardPath}/dashboard`) {
    return (
      currentPath === dashboardPath ||
      currentPath === `${dashboardPath}/dashboard`
    );
  }
  return currentPath === href || currentPath.startsWith(`${href}/`);
}

export default function RoleBottomNavigation({
  role,
}: {
  role: MobileNavigationRole;
}) {
  const [location] = useLocation();
  const items = getRoleNavigationItems(role);

  return (
    <nav
      aria-label={`${role === "seller" ? "Seller" : "Admin"} navigation`}
      className="fixed inset-x-0 bottom-0 z-50 border-t border-emerald-100 bg-white/95 px-2 py-2 shadow-[0_-8px_24px_rgba(15,23,42,0.08)] backdrop-blur-xl lg:hidden"
      style={{ paddingBottom: "max(0.5rem, env(safe-area-inset-bottom))" }}
    >
      <div className="mx-auto grid w-full max-w-4xl grid-cols-5 gap-1">
        {items.map(({ label, href }) => {
          const isActive = isRoleNavigationItemActive(href, location, role);
          return (
            <Link
              key={href}
              href={href}
              aria-label={label}
              title={label}
              aria-current={isActive ? "page" : undefined}
              className={`flex min-h-12 min-w-0 items-center justify-center whitespace-nowrap rounded-xl px-0.5 text-[10px] font-medium tracking-tight transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 sm:text-xs sm:tracking-normal ${
                isActive
                  ? "text-[#16834A]"
                  : "text-slate-500 hover:bg-emerald-50 hover:text-[#16834A]"
              }`}
            >
              {label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
