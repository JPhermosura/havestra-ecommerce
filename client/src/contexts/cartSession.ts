import type { CartItem } from "./CartContext";

export interface CartSessionState {
  owner: string;
  items: CartItem[];
}

export function getCartSessionKey(
  user: { id?: string; role?: string } | null,
  isAuthenticated: boolean,
  isLoading: boolean
) {
  if (isLoading) return "auth-loading";
  if (!user) return "guest";
  if (isAuthenticated && user.id && user.role === "buyer") {
    return `buyer:${user.id}`;
  }
  return `restricted:${user.id || "unknown"}:${user.role || "unknown"}`;
}

export function canUseBuyerCartApi(sessionKey: string) {
  return sessionKey.startsWith("buyer:");
}

export function getCartItemsForSession(
  state: CartSessionState,
  sessionKey: string
) {
  return state.owner === sessionKey ? state.items : [];
}
