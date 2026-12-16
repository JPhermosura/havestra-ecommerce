import { lazy, Suspense } from "react";
import { Toaster } from "./components/ui/sonner";
import { TooltipProvider } from "./components/ui/tooltip";
import { Route, Switch, useLocation } from "wouter";
import ErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider } from "./contexts/ThemeContext";
import { CartProvider } from "./contexts/CartContext";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import Navbar from "./components/Navbar";
import Footer from "./components/Footer";
import ProtectedRoute from "./components/ProtectedRoute";
import BuyerLayout from "@/components/BuyerLayout";
import BuyerBottomNavigation, {
  BuyerDesktopNavigation,
} from "@/components/BuyerBottomNavigation";
import RoleBottomNavigation from "@/components/RoleBottomNavigation";
import RoleBasedRedirect from "@/components/RoleBasedRedirect";

const NotFound = lazy(() => import("@/pages/NotFound"));
const Home = lazy(() => import("@/pages/Home"));
const Products = lazy(() => import("@/pages/Products"));
const ProductDetail = lazy(() => import("@/pages/ProductDetail"));
const Cart = lazy(() => import("@/pages/Cart"));
const Checkout = lazy(() => import("@/pages/Checkout"));
const Login = lazy(() => import("@/pages/Login"));
const PasswordReset = lazy(() => import("@/pages/PasswordReset"));
const Register = lazy(() => import("@/pages/Register"));
const Profile = lazy(() => import("@/pages/Profile"));
const IdVerificationStatus = lazy(() => import("@/pages/IdVerificationStatus"));
const Orders = lazy(() => import("@/pages/Orders"));
const OrderDetails = lazy(() => import("@/pages/OrderDetails"));
const Unauthorized = lazy(() => import("@/pages/Unauthorized"));
const ModernSellerDashboard = lazy(
  () => import("@/pages/seller/ModernSellerDashboard")
);
const BuyerDashboard = lazy(() => import("@/pages/buyer/BuyerDashboard"));
const DeliveryTracking = lazy(() => import("@/pages/buyer/DeliveryTracking"));
const NotificationsPage = lazy(() => import("@/pages/buyer/NotificationsPage"));
const AdminDashboard = lazy(() => import("@/pages/admin/AdminDashboard"));
const AdminSection = lazy(() => import("@/pages/admin/AdminSection"));
const AdminRegistrations = lazy(
  () => import("@/pages/admin/Registrations")
);
const ReservationHistory = lazy(() => import("@/pages/ReservationHistory"));

export function LayoutWrapper({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [location] = useLocation();

  if (location === "/register") {
    return <div className="min-h-dvh bg-[#f5f7ef]">{children}</div>;
  }

  // Modern dashboards have their own layouts
  if (location.startsWith("/buyer")) {
    if (user?.role !== "buyer") return <>{children}</>;
    return (
      <div className="min-h-dvh w-full bg-[#F7F9F5]">
        <BuyerDesktopNavigation />
        {children}
        <BuyerBottomNavigation />
      </div>
    );
  }
  if (location.startsWith("/seller")) {
    if (user?.role !== "seller") return <>{children}</>;
    return (
      <div className="role-iconless min-h-dvh pb-[calc(4.5rem+env(safe-area-inset-bottom))] lg:pb-0">
        {children}
        <RoleBottomNavigation role="seller" />
      </div>
    );
  }
  if (location.startsWith("/admin")) {
    if (user?.role !== "admin") return <>{children}</>;
    return (
      <div className="role-iconless min-h-dvh pb-[calc(4.5rem+env(safe-area-inset-bottom))] lg:pb-0">
        {children}
        <RoleBottomNavigation role="admin" />
      </div>
    );
  }

  const hasSellerNavigation = user?.role === "seller";
  const hasAdminNavigation = user?.role === "admin";
  return (
    <div
      className={`flex min-h-dvh w-full flex-col ${
        user?.role === "buyer"
          ? "pb-[calc(5rem+env(safe-area-inset-bottom))] md:pb-0"
          : hasSellerNavigation || hasAdminNavigation
              ? "role-iconless pb-[calc(4.5rem+env(safe-area-inset-bottom))] lg:pb-0"
            : ""
      }`}
    >
      <Navbar />
      {user?.role === "buyer" && <BuyerDesktopNavigation />}
      <main className="min-w-0 flex-1">{children}</main>
      <Footer />
      {user?.role === "buyer" && <BuyerBottomNavigation />}
      {hasSellerNavigation && <RoleBottomNavigation role="seller" />}
      {hasAdminNavigation && <RoleBottomNavigation role="admin" />}
    </div>
  );
}

function Router() {
  const { user, isLoading } = useAuth();
  const [location] = useLocation();

  return (
    <LayoutWrapper>
      {/* Categories removed for buyers */}
      <Suspense
        fallback={
          <div
            role="status"
            className="flex min-h-[50dvh] items-center justify-center px-4 text-sm text-slate-600"
          >
            Loading page...
          </div>
        }
      >
        <div key={location} className="route-enter">
          <Switch>
            {/* Public Routes - Auth Pages */}
            <Route path={"/login"} component={Login} />
            <Route path={"/forgot-password"} component={PasswordReset} />
            <Route path={"/register"} component={Register} />

            {/* Home Page */}
            <Route
              path={"/"}
              component={() => {
                if (isLoading) {
                  return (
                    <div className="flex min-h-full items-center justify-center">
                      <div className="text-center">
                        <div className="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-emerald-600"></div>
                        <p className="mt-4 text-gray-600">Loading...</p>
                      </div>
                    </div>
                  );
                }
                if (user) return <RoleBasedRedirect />;
                return <Home />;
              }}
            />

            {/* Protected User Routes */}
            <Route
              path={"/products"}
              component={() => (
                <ProtectedRoute>
                  {user?.role === "buyer" ? (
                    <RoleBasedRedirect />
                  ) : (
                    <Products />
                  )}
                </ProtectedRoute>
              )}
            />
            <Route
              path={"/product/:id"}
              component={() => (
                <ProtectedRoute>
                  <ProductDetail />
                </ProtectedRoute>
              )}
            />
            <Route
              path={"/cart"}
              component={() => (
                <ProtectedRoute>
                  <Cart />
                </ProtectedRoute>
              )}
            />
            <Route
              path={"/checkout"}
              component={() => (
                <ProtectedRoute>
                  <Checkout />
                </ProtectedRoute>
              )}
            />
            <Route
              path={"/profile"}
              component={() => (
                <ProtectedRoute>
                  <Profile />
                </ProtectedRoute>
              )}
            />
            <Route
              path={"/verification"}
              component={() => (
                <ProtectedRoute>
                  <IdVerificationStatus />
                </ProtectedRoute>
              )}
            />

            {/* Buyer Routes */}
            <Route
              path={"/buyer"}
              component={() => (
                <ProtectedRoute requiredRole="buyer">
                  <BuyerContainer />
                </ProtectedRoute>
              )}
            />
            <Route
              path={"/buyer/:rest*"}
              component={() => (
                <ProtectedRoute requiredRole="buyer">
                  <BuyerContainer />
                </ProtectedRoute>
              )}
            />
            <Route
              path={"/orders"}
              component={() => (
                <ProtectedRoute>
                  <Orders />
                </ProtectedRoute>
              )}
            />
            <Route
              path={"/orders/:id"}
              component={() => (
                <ProtectedRoute>
                  <OrderDetails />
                </ProtectedRoute>
              )}
            />
            <Route
              path={"/reservations"}
              component={() => (
                <ProtectedRoute requiredRole="buyer">
                  <ReservationHistory />
                </ProtectedRoute>
              )}
            />

            {/* Seller Routes */}
            <Route
              path={"/seller"}
              component={() => (
                <ProtectedRoute requiredRole="seller">
                  <ModernSellerDashboard />
                </ProtectedRoute>
              )}
            />
            <Route
              path={"/seller/dashboard"}
              component={() => (
                <ProtectedRoute requiredRole="seller">
                  <ModernSellerDashboard />
                </ProtectedRoute>
              )}
            />
            <Route
              path={"/seller/products"}
              component={() => (
                <ProtectedRoute requiredRole="seller">
                  <ModernSellerDashboard />
                </ProtectedRoute>
              )}
            />
            <Route
              path={"/seller/inventory"}
              component={() => (
                <ProtectedRoute requiredRole="seller">
                  <ModernSellerDashboard />
                </ProtectedRoute>
              )}
            />
            <Route
              path={"/seller/add-product"}
              component={() => (
                <ProtectedRoute requiredRole="seller">
                  <ModernSellerDashboard />
                </ProtectedRoute>
              )}
            />
            <Route
              path={"/seller/reviews"}
              component={() => (
                <ProtectedRoute requiredRole="seller">
                  <ModernSellerDashboard />
                </ProtectedRoute>
              )}
            />
            <Route
              path={"/seller/orders"}
              component={() => (
                <ProtectedRoute requiredRole="seller">
                  <ModernSellerDashboard />
                </ProtectedRoute>
              )}
            />
            <Route
              path={"/seller/reservations"}
              component={() => (
                <ProtectedRoute requiredRole="seller">
                  <ModernSellerDashboard />
                </ProtectedRoute>
              )}
            />
            <Route
              path={"/seller/order-summary"}
              component={() => (
                <ProtectedRoute requiredRole="seller">
                  <ModernSellerDashboard />
                </ProtectedRoute>
              )}
            />
            <Route
              path={"/seller/profile"}
              component={() => (
                <ProtectedRoute requiredRole="seller">
                  <ModernSellerDashboard />
                </ProtectedRoute>
              )}
            />
            <Route
              path={"/seller/analytics"}
              component={() => (
                <ProtectedRoute requiredRole="seller">
                  <ModernSellerDashboard />
                </ProtectedRoute>
              )}
            />
            <Route
              path={"/seller/wallet"}
              component={() => (
                <ProtectedRoute requiredRole="seller">
                  <ModernSellerDashboard />
                </ProtectedRoute>
              )}
            />
            <Route
              path={"/seller/deliveries"}
              component={() => (
                <ProtectedRoute requiredRole="seller">
                  <ModernSellerDashboard />
                </ProtectedRoute>
              )}
            />
            <Route
              path={"/seller/settings"}
              component={() => (
                <ProtectedRoute requiredRole="seller">
                  <ModernSellerDashboard />
                </ProtectedRoute>
              )}
            />

            {/* Admin Routes */}
            <Route
              path={"/admin"}
              component={() => (
                <ProtectedRoute requiredRole="admin">
                  <AdminDashboard />
                </ProtectedRoute>
              )}
            />
            <Route
              path={"/admin/registrations"}
              component={() => (
                <ProtectedRoute requiredRole="admin">
                  <AdminRegistrations />
                </ProtectedRoute>
              )}
            />
            <Route
              path={"/admin/:rest*"}
              component={() => (
                <ProtectedRoute requiredRole="admin">
                  <AdminSection />
                </ProtectedRoute>
              )}
            />

            {/* Unauthorized Route */}
            <Route path={"/unauthorized"} component={Unauthorized} />

            {/* 404 Route */}
            <Route path={"/404"} component={NotFound} />
            <Route component={NotFound} />
          </Switch>
        </div>
      </Suspense>
    </LayoutWrapper>
  );
}

function BuyerContainer() {
  const [location] = useLocation();

  return (
    <BuyerLayout>
      <Switch>
        <Route path="/buyer" component={BuyerDashboard} />
        <Route path="/buyer/delivery-tracking" component={DeliveryTracking} />
        <Route path="/buyer/notifications" component={NotificationsPage} />
        <Route path="/buyer/profile" component={Profile} />
        <Route component={BuyerDashboard} />
      </Switch>
    </BuyerLayout>
  );
}

function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider defaultTheme="light" switchable>
        <AuthProvider>
          <CartProvider>
            <TooltipProvider>
              <Toaster />
              <Router />
            </TooltipProvider>
          </CartProvider>
        </AuthProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;
