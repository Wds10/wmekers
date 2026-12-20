import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { ARS_RATE } from '../config/storeConfig';

export interface CartItem {
    id: string;
    title: string;
    price: number;
    preview_path?: string | null;
    category?: string | null;
    license?: string | null;
    file_path?: string | null;
}

interface CartContextType {
    items: CartItem[];
    isOpen: boolean;
    itemCount: number;
    totalUsd: number;
    totalArs: number;
    openCart: () => void;
    closeCart: () => void;
    toggleCart: () => void;
    addItem: (item: CartItem, openDrawer?: boolean) => void;
    removeItem: (id: string) => void;
    clearCart: () => void;
    hasItem: (id: string) => boolean;
}

const STORAGE_KEY = 'w3d_cart_v1';

const CartContext = createContext<CartContextType | undefined>(undefined);

export function CartProvider({ children }: { children: React.ReactNode }) {
    const [items, setItems] = useState<CartItem[]>(() => {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (!raw) return [];
            const parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed : [];
        } catch {
            return [];
        }
    });
    const [isOpen, setIsOpen] = useState(false);

    useEffect(() => {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
        } catch {
            // ignore storage quota errors
        }
    }, [items]);

    const addItem = (item: CartItem, openDrawer = true) => {
        if (item.price <= 0) return; // Free models download directly
        setItems((prev) => {
            if (prev.some((existing) => existing.id === item.id)) return prev;
            return [...prev, item];
        });
        if (openDrawer) setIsOpen(true);
    };

    const removeItem = (id: string) => {
        setItems((prev) => prev.filter((item) => item.id !== id));
    };

    const clearCart = () => setItems([]);

    const hasItem = (id: string) => items.some((item) => item.id === id);

    const totalUsd = useMemo(
        () => items.reduce((sum, item) => sum + Number(item.price || 0), 0),
        [items]
    );
    const totalArs = Math.round(totalUsd * ARS_RATE);

    return (
        <CartContext.Provider
            value={{
                items,
                isOpen,
                itemCount: items.length,
                totalUsd,
                totalArs,
                openCart: () => setIsOpen(true),
                closeCart: () => setIsOpen(false),
                toggleCart: () => setIsOpen((v) => !v),
                addItem,
                removeItem,
                clearCart,
                hasItem,
            }}
        >
            {children}
        </CartContext.Provider>
    );
}

export function useCart() {
    const context = useContext(CartContext);
    if (!context) {
        throw new Error('useCart must be used within a CartProvider');
    }
    return context;
}
