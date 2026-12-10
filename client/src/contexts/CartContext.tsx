import React, {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import axios from "axios";
import { useAuth } from "./AuthContext";
import {
  canUseBuyerCartApi,
  getCartItemsForSession,
  getCartSessionKey,
  type CartSessionState,
} from "./cartSession";

export interface CartItem {
  id: string;
  title: string;
  price: number;
  image: string;
  quantity: number;
  category: string;
  weight?: number;
  sellerId?: string;
  farmerId?: string;
}

interface CartContextType {
  items: CartItem[];
  addToCart: (item: CartItem) => Promise<void>;
  removeFromCart: (id: string) => Promise<void>;
  updateQuantity: (id: string, quantity: number) => Promise<void>;
  clearCart: () => Promise<void>;
  totalItems: number;
  totalPrice: number;
}

const CartContext = createContext<CartContextType | undefined>(undefined);

function mapBackendCartItem(item: any): CartItem {
  return {
    id: item.productId,
    title: item.productName,
    price: item.unitPrice,
    image: item.productImage,
    quantity: item.quantity,
    category: item.category || "",
    sellerId: item.sellerId || item.farmerId,
    farmerId: item.farmerId,
  };
}

export function CartProvider({ children }: { children: React.ReactNode }) {
  const { user, isAuthenticated, isLoading } = useAuth();
  const sessionKey = getCartSessionKey(user, isAuthenticated, isLoading);
  const sessionIdentityRef = useRef({ key: sessionKey, version: 0 });
  if (sessionIdentityRef.current.key !== sessionKey) {
    sessionIdentityRef.current = {
      key: sessionKey,
      version: sessionIdentityRef.current.version + 1,
    };
  }
  const [cartState, setCartState] = useState<CartSessionState>({
    owner: "",
    items: [],
  });
  const items = getCartItemsForSession(cartState, sessionKey);

  const isCurrentSession = (identity: { key: string; version: number }) =>
    sessionIdentityRef.current.key === identity.key &&
    sessionIdentityRef.current.version === identity.version;

  const updateSessionItems = (
    identity: { key: string; version: number },
    update: (current: CartItem[]) => CartItem[]
  ) => {
    setCartState(current => {
      if (!isCurrentSession(identity)) return current;
      const currentItems =
        current.owner === identity.key ? current.items : [];
      return { owner: identity.key, items: update(currentItems) };
    });
  };

  useEffect(() => {
    const identity = sessionIdentityRef.current;
    let cancelled = false;
    if (sessionKey === "guest") {
      const savedCart = localStorage.getItem("ecommerce_cart");
      if (savedCart) {
        try {
          const parsedCart = JSON.parse(savedCart);
          if (Array.isArray(parsedCart)) {
            setCartState({ owner: sessionKey, items: parsedCart });
          } else {
            throw new Error("Stored cart must be an array");
          }
        } catch (error) {
          console.error("Failed to load cart from localStorage:", error);
          setCartState({ owner: sessionKey, items: [] });
        }
      } else {
        setCartState({ owner: sessionKey, items: [] });
      }
      return () => {
        cancelled = true;
      };
    }

    if (!canUseBuyerCartApi(sessionKey)) {
      setCartState({ owner: sessionKey, items: [] });
      return () => {
        cancelled = true;
      };
    }

    setCartState(current =>
      current.owner === sessionKey
        ? current
        : { owner: sessionKey, items: [] }
    );
    void axios
      .get("/api/cart")
      .then(response => {
        if (cancelled || !isCurrentSession(identity)) return;
        const backendItems =
          response.data.items?.map(mapBackendCartItem) ?? [];
        setCartState({ owner: sessionKey, items: backendItems });
      })
      .catch(error => {
        if (!cancelled && isCurrentSession(identity)) {
          console.error("Failed to load cart from server:", error);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [sessionKey]);

  useEffect(() => {
    if (sessionKey === "guest" && cartState.owner === "guest") {
      localStorage.setItem("ecommerce_cart", JSON.stringify(cartState.items));
    }
  }, [cartState, sessionKey]);

  const addToCart = async (item: CartItem) => {
    const identity = sessionIdentityRef.current;
    if (canUseBuyerCartApi(identity.key)) {
      try {
        const response = await axios.post("/api/cart", {
          productId: item.id,
          quantity: item.quantity,
        });
        if (!isCurrentSession(identity)) return;
        const backendItems = response.data.items?.map(mapBackendCartItem) ?? [];
        setCartState({ owner: identity.key, items: backendItems });
        return;
      } catch (error) {
        console.error("Failed to add item to server cart:", error);
        throw error;
      }
    }
    if (identity.key !== "guest") return;

    updateSessionItems(identity, prevItems => {
      const existingItem = prevItems.find(
        i => i.id === item.id && i.weight === item.weight
      );
      if (existingItem) {
        return prevItems.map(i =>
          i.id === item.id && i.weight === item.weight
            ? { ...i, quantity: i.quantity + item.quantity }
            : i
        );
      }
      return [...prevItems, item];
    });
  };

  const removeFromCart = async (id: string) => {
    const identity = sessionIdentityRef.current;
    if (canUseBuyerCartApi(identity.key)) {
      try {
        const response = await axios.delete(`/api/cart/${id}`);
        if (!isCurrentSession(identity)) return;
        const backendItems = response.data.items?.map(mapBackendCartItem) ?? [];
        setCartState({ owner: identity.key, items: backendItems });
        return;
      } catch (error) {
        console.error("Failed to remove item from server cart:", error);
      }
    }
    if (identity.key === "guest" || canUseBuyerCartApi(identity.key)) {
      updateSessionItems(identity, prevItems =>
        prevItems.filter(i => i.id !== id)
      );
    }
  };

  const updateQuantity = async (id: string, quantity: number) => {
    if (quantity <= 0) {
      await removeFromCart(id);
      return;
    }

    const identity = sessionIdentityRef.current;
    if (canUseBuyerCartApi(identity.key)) {
      try {
        const response = await axios.put(`/api/cart/${id}`, { quantity });
        if (!isCurrentSession(identity)) return;
        const backendItems = response.data.items?.map(mapBackendCartItem) ?? [];
        setCartState({ owner: identity.key, items: backendItems });
        return;
      } catch (error) {
        console.error("Failed to update server cart item:", error);
      }
    }

    if (identity.key === "guest" || canUseBuyerCartApi(identity.key)) {
      updateSessionItems(identity, prevItems =>
        prevItems.map(i => (i.id === id ? { ...i, quantity } : i))
      );
    }
  };

  const clearCart = async () => {
    const identity = sessionIdentityRef.current;
    if (canUseBuyerCartApi(identity.key)) {
      try {
        await axios.post("/api/cart/clear");
      } catch (error) {
        console.error("Failed to clear server cart:", error);
      }
    } else if (identity.key !== "guest") {
      return;
    }
    updateSessionItems(identity, () => []);
  };

  const totalItems = items.reduce((sum, item) => sum + item.quantity, 0);
  const totalPrice = items.reduce(
    (sum, item) => sum + item.price * item.quantity,
    0
  );

  return (
    <CartContext.Provider
      value={{
        items,
        addToCart,
        removeFromCart,
        updateQuantity,
        clearCart,
        totalItems,
        totalPrice,
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  const context = useContext(CartContext);
  if (!context) {
    throw new Error("useCart must be used within CartProvider");
  }
  return context;
}
