import axios from "axios";
import type { User } from "./AuthContext";

export const AUTH_TOKEN_KEY = "token";
export const AUTH_USER_KEY = "user";
export const LEGACY_AUTH_TOKEN_KEYS = [
  "ecommerce_token",
  "auth_token",
] as const;
export const LEGACY_AUTH_USER_KEYS = ["ecommerce_user"] as const;

export function clearLegacyAuthSession() {
  for (const key of [
    AUTH_TOKEN_KEY,
    AUTH_USER_KEY,
    ...LEGACY_AUTH_TOKEN_KEYS,
    ...LEGACY_AUTH_USER_KEYS,
  ]) {
    localStorage.removeItem(key);
  }
}

export function normalizeRole(role: unknown): User["role"] {
  const rawRole = String(role ?? "buyer")
    .trim()
    .toLowerCase();
  if (rawRole === "seller" || rawRole === "buyer" || rawRole === "admin") {
    return rawRole;
  }
  return "buyer";
}

export function createSessionUser(userData: any): User {
  const role = normalizeRole(userData.role);
  return {
    ...userData,
    id: userData.id ?? userData._id ?? "",
    role,
    isFarmer:
      userData.isFarmer ??
      (role === "seller" ||
        String(userData.email || "")
          .toLowerCase()
          .includes("farmer")),
  };
}

export function persistAuthSession(responseToken: string, userData: any) {
  const user = createSessionUser(userData);
  axios.defaults.headers.common.Authorization = `Bearer ${responseToken}`;
  sessionStorage.setItem(AUTH_TOKEN_KEY, responseToken);
  sessionStorage.setItem(AUTH_USER_KEY, JSON.stringify(user));
  clearLegacyAuthSession();
  return user;
}

export function getRoleDashboardDestination(role: User["role"]) {
  const normalizedRole = normalizeRole(role);
  if (normalizedRole === "seller") return "/seller/dashboard";
  if (normalizedRole === "admin") return "/admin";
  return "/buyer";
}

export function getLoginDestination(
  role: User["role"],
  location: string,
  search = ""
) {
  const dashboard = getRoleDashboardDestination(role);
  if (normalizeRole(role) !== "buyer") return dashboard;

  const query = location.includes("?")
    ? location.slice(location.indexOf("?") + 1)
    : search.replace(/^\?/, "");
  const category = new URLSearchParams(query).get("category");
  if (category !== "Fruits" && category !== "Vegetables") return dashboard;

  return `/buyer?category=${encodeURIComponent(category)}`;
}

export function getRegistrationDestination(role: User["role"]) {
  return getRoleDashboardDestination(role);
}
