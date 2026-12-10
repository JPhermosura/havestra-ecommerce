import { describe, expect, it } from "vitest";
import {
  canUseBuyerCartApi,
  getCartItemsForSession,
  getCartSessionKey,
  type CartSessionState,
} from "./cartSession";
import type { CartItem } from "./CartContext";

const item: CartItem = {
  id: "synthetic-product",
  title: "Synthetic produce",
  price: 12,
  image: "",
  quantity: 1,
  category: "Produce",
};

describe("cart session isolation", () => {
  it("keeps the guest cart local instead of enabling authenticated API access", () => {
    const guestKey = getCartSessionKey(null, false, false);
    const guestState: CartSessionState = { owner: guestKey, items: [item] };

    expect(guestKey).toBe("guest");
    expect(canUseBuyerCartApi(guestKey)).toBe(false);
    expect(getCartItemsForSession(guestState, guestKey)).toEqual([item]);
  });

  it("allows only authenticated Buyers to use the cart API", () => {
    expect(
      canUseBuyerCartApi(
        getCartSessionKey(
          { id: "buyer-id", role: "buyer" },
          true,
          false
        )
      )
    ).toBe(true);
    for (const role of ["seller", "admin"]) {
      expect(
        canUseBuyerCartApi(
          getCartSessionKey({ id: "user-id", role }, true, false)
        )
      ).toBe(false);
    }
  });

  it("hides previous session items after logout, account changes, or role changes", () => {
    const buyerKey = getCartSessionKey(
      { id: "buyer-a", role: "buyer" },
      true,
      false
    );
    const cartState: CartSessionState = { owner: buyerKey, items: [item] };

    expect(
      getCartItemsForSession(cartState, getCartSessionKey(null, false, false))
    ).toEqual([]);
    expect(
      getCartItemsForSession(
        cartState,
        getCartSessionKey({ id: "buyer-b", role: "buyer" }, true, false)
      )
    ).toEqual([]);
    expect(
      getCartItemsForSession(
        cartState,
        getCartSessionKey({ id: "buyer-a", role: "seller" }, true, false)
      )
    ).toEqual([]);
    expect(getCartItemsForSession(cartState, buyerKey)).toEqual([item]);
  });
});
