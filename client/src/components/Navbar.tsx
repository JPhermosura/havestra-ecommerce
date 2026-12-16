import { useState } from "react";
import { Link, useLocation } from "wouter";
import { useAuth } from "@/contexts/AuthContext";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import { Menu, X } from "lucide-react";
import BrandMark from "@/components/BrandMark";

export default function Navbar() {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [location, navigate] = useLocation();
  const { isAuthenticated, user, logout } = useAuth();
  const iconlessRole = user?.role === "seller" || user?.role === "admin";
  const isPublicAuthRoute =
    location.startsWith("/login") || location.startsWith("/forgot-password");

  const logoHref = isAuthenticated
    ? user?.role === "seller"
      ? "/seller/dashboard"
      : user?.role === "admin"
        ? "/admin"
        : "/buyer"
    : "/";

  const closeMenu = () => setIsMenuOpen(false);

  const handleNavigate = (href: string) => {
    closeMenu();
    navigate(href);
  };

  return (
    <nav className="sticky top-0 z-50 border-b border-emerald-900/10 bg-[#fffdf8]/95 shadow-[0_8px_24px_-22px_rgba(6,78,59,0.7)] backdrop-blur-2xl">
      <div className="container">
        <div className="flex h-16 items-center justify-between gap-3">
          {/* Logo */}
          <Link
            href={logoHref}
            className="flex shrink-0 items-center gap-2 font-bold text-xl text-emerald-800 transition-colors hover:text-emerald-600 sm:text-2xl"
          >
            {!iconlessRole && (
              <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-green-800 text-white shadow-md shadow-emerald-900/20">
                <BrandMark className="h-6 w-6" />
              </span>
            )}
            <span>Havestra</span>
          </Link>

          {/* Right Icons */}
          <div className="flex items-center gap-2 sm:gap-3">
            {/* Admin profile dropdown */}
            {isAuthenticated && user?.role === "admin" && (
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
                  side="bottom"
                  sideOffset={8}
                >
                  <DropdownMenuLabel className="px-3 py-2">
                    <div className="flex flex-col">
                      <span className="font-medium">{user?.name}</span>
                      <span className="text-xs text-slate-500 truncate">
                        {user?.phone || "Not set"}
                      </span>
                    </div>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={() => navigate("/admin/settings")}
                    className="px-3 py-2 hover:bg-emerald-50 rounded-md transition-colors"
                  >
                    My Profile
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={() => {
                      logout();
                      navigate("/login");
                    }}
                    className="px-3 py-2 hover:bg-emerald-50 rounded-md transition-colors"
                  >
                    Logout
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}

            {/* Seller profile dropdown */}
            {isAuthenticated && user?.role === "seller" && (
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
                  side="bottom"
                  align="end"
                  sideOffset={8}
                  className="w-56 bg-white rounded-xl shadow-2xl border border-slate-100 overflow-hidden p-2"
                >
                  <DropdownMenuLabel className="px-3 py-2">
                    <div className="text-sm font-semibold text-slate-900">
                      {user?.name}
                    </div>
                    <div className="text-xs text-slate-500 truncate">
                      {user?.phone || "Not set"}
                    </div>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={() => navigate("/seller/profile")}
                    className="px-3 py-2 hover:bg-emerald-50 rounded-md transition-colors"
                  >
                    <span className="text-sm">My Profile</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => {
                      logout();
                      navigate("/login", { replace: true });
                    }}
                    className="px-3 py-2 hover:bg-emerald-50 rounded-md transition-colors text-sm text-slate-700"
                  >
                    <span>Logout</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}

            <div className="hidden items-center gap-2 md:flex">
              {isAuthenticated ? (
                user?.role === "buyer" ? null : (
                  <Link
                    href={logoHref}
                    className="inline-flex items-center gap-2 rounded-full bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-800 hover:shadow-md"
                  >
                    Dashboard
                  </Link>
                )
              ) : isPublicAuthRoute ? null : (
                <>
                  <Link
                    href="/login"
                    className="rounded-full px-4 py-2 text-sm font-semibold text-slate-700 transition-colors hover:bg-emerald-50 hover:text-emerald-800"
                  >
                    Sign in
                  </Link>
                  <Link
                    href="/register"
                    className="rounded-full bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-800 hover:shadow-md"
                  >
                    Create account
                  </Link>
                </>
              )}
            </div>

            {/* Mobile Menu Toggle */}
            {!isAuthenticated && !isPublicAuthRoute && (
              <button
                type="button"
                onClick={() => setIsMenuOpen(!isMenuOpen)}
                className="inline-flex h-11 w-11 items-center justify-center rounded-xl text-emerald-900 transition-colors hover:bg-emerald-50 focus-visible:outline-emerald-600 md:hidden"
                aria-label={isMenuOpen ? "Close menu" : "Open menu"}
                aria-expanded={isMenuOpen}
                aria-controls="mobile-primary-navigation"
              >
                {isMenuOpen ? <X size={20} /> : <Menu size={20} />}
              </button>
            )}
          </div>
        </div>
      </div>

      {!isAuthenticated && !isPublicAuthRoute && isMenuOpen && (
        <div
          id="mobile-primary-navigation"
          className="nav-mobile-panel border-t border-emerald-100 bg-[#fffdf8]/95 shadow-lg shadow-emerald-950/5 backdrop-blur-xl md:hidden"
        >
          <div className="container px-4 py-4 space-y-2">
            <button
              type="button"
              onClick={() => handleNavigate("/")}
              className="w-full rounded-lg px-4 py-3 text-left text-emerald-900 transition-colors hover:bg-emerald-50"
            >
              Home
            </button>
            <button
              type="button"
              onClick={() => handleNavigate("/products")}
              className="w-full rounded-lg px-4 py-3 text-left text-emerald-900 transition-colors hover:bg-emerald-50"
            >
              Shop Products
            </button>
            <button
              type="button"
              onClick={() => handleNavigate("/login")}
              className="w-full rounded-lg px-4 py-3 text-left text-emerald-900 transition-colors hover:bg-emerald-50"
            >
              Login
            </button>
            <button
              type="button"
              onClick={() => handleNavigate("/register")}
              className="w-full rounded-lg px-4 py-3 text-left text-emerald-900 transition-colors hover:bg-emerald-50"
            >
              Register
            </button>
          </div>
        </div>
      )}
    </nav>
  );
}
