import { useState } from 'react';
import {
    X,
    ShoppingCart,
    Trash2,
    Loader2,
    CreditCard,
    Package,
    Smartphone,
    AlertCircle,
    ShieldCheck,
} from 'lucide-react';
import { useCart } from '../context/CartContext';
import { useAuth } from '../context/AuthContext';
import {
    formatArs,
    formatUsd,
    getOrCreateBuyerId,
    getPreviewUrl,
    isMobileDevice,
} from '../config/storeConfig';

export default function CartDrawer() {
    const { items, isOpen, closeCart, removeItem, clearCart, totalUsd, totalArs } = useCart();
    const { user } = useAuth();

    const [loadingMp, setLoadingMp] = useState(false);
    const [guestEmail, setGuestEmail] = useState(() => localStorage.getItem('w3d_guest_email') || '');
    const [errorMsg, setErrorMsg] = useState<string | null>(null);

    if (!isOpen) return null;

    const handleMercadoPagoCheckout = async () => {
        if (items.length === 0) return;

        const buyerEmail = (user?.email || guestEmail).trim();
        if (!buyerEmail || !buyerEmail.includes('@')) {
            setErrorMsg('Ingresá tu correo electrónico para continuar con el pago.');
            return;
        }
        try {
            localStorage.setItem('w3d_guest_email', buyerEmail);
        } catch {
            // ignore
        }

        const buyerId = getOrCreateBuyerId(user?.id);
        setErrorMsg(null);
        setLoadingMp(true);
        try {
            const response = await fetch('/api/create-preference', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    items: items.map((item) => ({
                        productId: item.id,
                        title: item.title,
                        unit_price: item.price,
                    })),
                    productId: items[0].id,
                    userId: buyerId,
                    buyerEmail,
                }),
            });
            const data = await response.json();
            if (!response.ok || !data.init_point) {
                throw new Error(data.error || 'No se pudo iniciar el pago con Mercado Pago.');
            }
            localStorage.setItem('last_model_id', items[0].id);
            localStorage.setItem('last_model_ids', JSON.stringify(items.map((i) => i.id)));
            window.location.href = data.init_point;
        } catch (err: any) {
            setErrorMsg(err.message || 'Error al conectar con Mercado Pago.');
        } finally {
            setLoadingMp(false);
        }
    };

    const mobile = isMobileDevice();

    return (
        <div className="fixed inset-0 z-[100] flex justify-end bg-black/70 backdrop-blur-sm">
            <div className="absolute inset-0" onClick={closeCart} />

            <aside className="relative w-full max-w-md bg-[#0f1117] border-l border-white/10 h-full flex flex-col shadow-2xl">
                {/* Header */}
                <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                        <ShoppingCart className="text-primary" size={22} />
                        <h2 className="text-lg font-bold">Tu Carrito ({items.length})</h2>
                    </div>
                    <button
                        onClick={closeCart}
                        className="p-1.5 rounded-lg hover:bg-white/10 text-gray-400 hover:text-white transition-colors"
                        aria-label="Cerrar carrito"
                    >
                        <X size={20} />
                    </button>
                </div>

                {/* Items */}
                <div className="flex-1 overflow-y-auto p-5 space-y-3">
                    {items.length === 0 ? (
                        <div className="h-full flex flex-col items-center justify-center text-center text-gray-400 space-y-3 py-12">
                            <ShoppingCart size={44} className="opacity-30" />
                            <p className="font-medium text-white/80">Tu carrito está vacío</p>
                            <p className="text-sm max-w-xs">
                                Agregá modelos STL/3D desde el catálogo para pagar todos juntos y descargarlos automáticamente.
                            </p>
                        </div>
                    ) : (
                        <>
                            {items.map((item) => {
                                const thumb = getPreviewUrl(item.preview_path);
                                return (
                                    <div
                                        key={item.id}
                                        className="flex items-center gap-3 bg-white/5 border border-white/10 rounded-xl p-3"
                                    >
                                        <div className="w-16 h-16 rounded-lg bg-black/50 overflow-hidden flex-shrink-0 flex items-center justify-center">
                                            {thumb ? (
                                                <img src={thumb} alt={item.title} className="w-full h-full object-contain" />
                                            ) : (
                                                <Package className="text-gray-500" size={24} />
                                            )}
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <div className="font-semibold text-sm truncate">{item.title}</div>
                                            <div className="text-xs text-gray-400">
                                                {item.category || 'Modelo 3D'}
                                                {item.license ? ` · ${item.license}` : ''}
                                            </div>
                                            <div className="text-sm font-bold text-primary mt-0.5">
                                                {formatArs(item.price)}
                                                <span className="text-xs font-normal text-gray-500 ml-1.5">
                                                    ({formatUsd(item.price)})
                                                </span>
                                            </div>
                                        </div>
                                        <button
                                            onClick={() => removeItem(item.id)}
                                            className="p-2 rounded-lg text-gray-400 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                                            aria-label={`Quitar ${item.title}`}
                                        >
                                            <Trash2 size={16} />
                                        </button>
                                    </div>
                                );
                            })}

                            <button
                                onClick={clearCart}
                                className="text-xs text-gray-500 hover:text-red-400 underline"
                            >
                                Vaciar carrito
                            </button>
                        </>
                    )}
                </div>

                {/* Checkout footer - 100% automatic Mercado Pago (no personal bank data shown) */}
                {items.length > 0 && (
                    <div className="border-t border-white/10 p-5 space-y-4 bg-black/40">
                        <div className="flex items-baseline justify-between">
                            <span className="text-gray-400 text-sm">Total a pagar</span>
                            <div className="text-right">
                                <div className="text-2xl font-bold text-white">
                                    ${totalArs.toLocaleString('es-AR')} ARS
                                </div>
                                <div className="text-xs text-gray-400">Equivalente a {formatUsd(totalUsd)}</div>
                            </div>
                        </div>

                        {!user && (
                            <div className="space-y-1.5">
                                <label className="block text-xs text-gray-300 font-medium">
                                    Tu correo electrónico (sin registro ni clave)
                                </label>
                                <input
                                    type="email"
                                    value={guestEmail}
                                    onChange={(e) => setGuestEmail(e.target.value)}
                                    placeholder="tu@email.com"
                                    className="w-full bg-white/5 border border-white/15 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-gray-500 focus:border-primary focus:outline-none"
                                />
                            </div>
                        )}

                        {errorMsg && (
                            <div className="flex items-start gap-2 text-xs text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg p-3">
                                <AlertCircle size={15} className="flex-shrink-0 mt-0.5" />
                                <span>{errorMsg}</span>
                            </div>
                        )}

                        <button
                            onClick={handleMercadoPagoCheckout}
                            disabled={loadingMp}
                            className="w-full py-3.5 px-4 bg-[#009EE3] hover:bg-[#008ED0] disabled:opacity-60 text-white font-bold rounded-xl transition-all flex items-center justify-center gap-2 shadow-lg shadow-[#009EE3]/20"
                        >
                            {loadingMp ? (
                                <>
                                    <Loader2 className="animate-spin" size={18} />
                                    <span>Redirigiendo a Mercado Pago...</span>
                                </>
                            ) : (
                                <>
                                    {mobile ? <Smartphone size={18} /> : <CreditCard size={18} />}
                                    <span>Pagar con Mercado Pago</span>
                                </>
                            )}
                        </button>

                        <p className="text-[11px] text-center text-gray-400 flex items-center justify-center gap-1.5">
                            <ShieldCheck size={14} className="text-emerald-400 flex-shrink-0" />
                            <span>
                                Pago seguro y automático. Al aprobarse se habilita la descarga al instante sin compartir datos bancarios.
                            </span>
                        </p>
                    </div>
                )}
            </aside>
        </div>
    );
}
