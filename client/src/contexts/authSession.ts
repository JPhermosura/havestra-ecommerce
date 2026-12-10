import axios from "axios";
import type { User } from "./AuthContext";

export const AUTH_TOKEN_KEY = "token";
export const AUTH_USER_KEY = "user";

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
        String(userData.email || "").toLowerCase().includes("farmer")),
  };
}

export function persistAuthSession(responseToken: string, userData: any) {
  const user = createSessionUser(userData);
  axios.defaults.headers.common.Authorization = `Bearer ${responseToken}`;
  localStorage.setItem(AUTH_TOKEN_KEY, responseToken);
  localStorage.setItem(AUTH_USER_KEY, JSON.stringify(user));
  return user;
}

export function getRegistrationDestination(role: User["role"]) {
  return role === "seller" ? "/seller/dashboard" : "/buyer";
}
