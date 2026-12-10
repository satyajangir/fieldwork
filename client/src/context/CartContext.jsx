import { createContext, useContext, useEffect, useState } from 'react';

const STORAGE_KEY = 'fieldwork.cart.v1';
const CartContext = createContext(null);

function loadInitialCart() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function CartProvider({ children }) {
  const [items, setItems] = useState(loadInitialCart);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    } catch {
      // Ignore storage quota errors
    }
  }, [items]);

  function addItem(entry) {
    setItems((prev) => {
      const idx = prev.findIndex(
        (i) =>
          i.equipmentId === entry.equipmentId &&
          i.startDate === entry.startDate &&
          i.endDate === entry.endDate
      );
      if (idx >= 0) {
        const next = [...prev];
        const existing = next[idx];
        const units = Math.min(3, existing.units + entry.units);
        next[idx] = {
          ...existing,
          units,
          totalCents: existing.totalDays * existing.dailyRateCents * units,
        };
        return next;
      }
      return [
        ...prev,
        {
          ...entry,
          cartItemId: `${entry.equipmentId}:${entry.startDate}:${entry.endDate}`,
        },
      ];
    });
  }

  function updateUnits(cartItemId, nextUnits) {
    const clamped = Math.max(1, Math.min(3, Number(nextUnits) || 1));
    setItems((prev) =>
      prev.map((i) =>
        i.cartItemId === cartItemId
          ? {
              ...i,
              units: clamped,
              totalCents: i.totalDays * i.dailyRateCents * clamped,
            }
          : i
      )
    );
  }

  function removeItem(cartItemId) {
    setItems((prev) => prev.filter((i) => i.cartItemId !== cartItemId));
  }

  function clearCart() {
    setItems([]);
  }

  const itemCount = items.reduce((sum, i) => sum + (i.units || 1), 0);
  const subtotalCents = items.reduce((sum, i) => sum + (i.totalCents || 0), 0);

  return (
    <CartContext.Provider
      value={{
        items,
        itemCount,
        subtotalCents,
        addItem,
        updateUnits,
        removeItem,
        clearCart,
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used inside CartProvider.');
  return ctx;
}
