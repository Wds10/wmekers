
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import ThreeViewer from '../components/ThreeViewer';
import { ShoppingCart, User as UserIcon, ShoppingBag, Loader2, Package, Check, CreditCard, ChevronLeft, ChevronRight, Box, Play } from 'lucide-react';
import { PayPalScriptProvider, PayPalButtons } from "@paypal/react-paypal-js";
import { useCart } from '../context/CartContext';
import {
    ARS_RATE,
    formatArs,
    getDownloadFilename,
    getOrCreateBuyerId,
    getPreviewUrl,
} from '../config/storeConfig';
import { getDemoModelById } from '../config/demoModels';

export default function ProductDetail() {
    const { id } = useParams();
    // const [searchParams] = useSearchParams();
    const { user, profile } = useAuth();
    const { t } = useLanguage();
    const { addItem, hasItem, openCart } = useCart();
    const [model, setModel] = useState<any>(null);
    const [loading, setLoading] = useState(true);
    const [signedUrl, setSignedUrl] = useState<string | null>(null);
    const [hasPurchased, setHasPurchased] = useState(false);
    const [activeMediaIndex, setActiveMediaIndex] = useState(0);

    // MP State
    const [preferenceId, setPreferenceId] = useState<string | null>(null);
    const [creatingPreference, setCreatingPreference] = useState(false);
    const [guestEmail, setGuestEmail] = useState(() => localStorage.getItem('w3d_guest_email') || '');

    useEffect(() => {
        if (id) {
            setActiveMediaIndex(0);
            // Restore from LocalStorage if available (Fix for reload/lost session)
            const cachedUrl = localStorage.getItem(`purchased_${id}`);
            if (cachedUrl) {
                console.log("Restored purchase from cache");
                setSignedUrl(cachedUrl);
                setHasPurchased(true);
            }
            fetchModel(id);
        }
    }, [id, user]);

    useEffect(() => {
        // Realtime Subscription for automatic updates logic
        const channel = supabase
            .channel('transactions-update')
            .on(
                'postgres_changes',
                {
                    event: 'INSERT',
                    schema: 'public',
                    table: 'transactions',
                    filter: user ? `buyer_id=eq.${user.id}` : undefined
                },
                (payload) => {
                    console.log('Realtime transaction received:', payload);
                    if (
                        payload.new.model_id === model?.id &&
                        (payload.new.status === 'completed' || payload.new.status === 'approved')
                    ) {
                        setHasPurchased(true);
                        // Auto Download with delay
                        setTimeout(() => {
                            handleDownload();
                        }, 1000);
                    }
                }
            )
            .subscribe();

        return () => {
            supabase.removeChannel(channel);
        };
    }, [user, model, hasPurchased, t]);

    const fetchModel = async (modelId: string) => {
        try {
            const { data, error } = await supabase
                .from('models')
                .select('*, profiles(full_name, country)')
                .eq('id', modelId)
                .single();

            const resolvedData = !error && data ? data : getDemoModelById(modelId);
            if (!resolvedData) throw error || new Error('Model not found');
            setModel(resolvedData);
            const isDemoFallback = !data || Boolean(error);

            // CHECK TRANSACTION STATUS FIRST (do not expose paid download URLs to non-buyers)
            let unlocked = false;
            if (!isDemoFallback && user) {
                const { data: tx } = await supabase
                    .from('transactions')
                    .select('status')
                    .eq('buyer_id', user.id)
                    .eq('model_id', modelId)
                    .in('status', ['completed', 'approved'])
                    .limit(1)
                    .single();

                if (tx) {
                    unlocked = true;
                    setHasPurchased(true);
                } else {
                    if (resolvedData.price === 0) {
                        await createFreeTransaction(modelId, user.id);
                        unlocked = true;
                        setHasPurchased(true);
                    } else if (resolvedData.seller_id === user.id || profile?.role === 'admin') {
                        unlocked = true;
                        setHasPurchased(true);
                    }
                }
            } else if (resolvedData.price === 0) {
                unlocked = true;
                setHasPurchased(true);
            }

            // Generate signed URL only when unlocked OR when there's no image preview (needed by ThreeViewer)
            if (!isDemoFallback && (unlocked || !resolvedData.preview_path)) {
                const { data: signData } = await supabase
                    .storage
                    .from('models')
                    .createSignedUrl(resolvedData.file_path, 3600);
                if (signData) setSignedUrl(signData.signedUrl);
            }
        } catch (err) {
            console.error(err);
        } finally {
            setLoading(false);
        }
    };

    const createFreeTransaction = async (modelId: string, userId: string) => {
        try {
            const { error } = await supabase.from('transactions').insert({
                buyer_id: userId,
                model_id: modelId,
                amount: 0,
                platform_fee: 0,
                seller_earnings: 0,
                payment_method: 'free',
                status: 'completed',
                payment_id: `free_${userId}_${modelId}`
            });
            if (error) console.error("Error creating free tx:", error);
        } catch (e) {
            console.error(e);
        }
    };

    const handleCreatePreference = async () => {
        const buyerEmail = (user?.email || guestEmail).trim();
        if (!buyerEmail || !buyerEmail.includes('@')) {
            alert('Ingresá tu correo electrónico para continuar con el pago.');
            return;
        }
        try {
            localStorage.setItem('w3d_guest_email', buyerEmail);
        } catch {
            // ignore
        }

        const buyerId = getOrCreateBuyerId(user?.id);
        setCreatingPreference(true);
        try {
            localStorage.setItem('last_model_id', model.id);
            localStorage.setItem('last_model_ids', JSON.stringify([model.id]));
            const response = await fetch('/api/create-preference', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    title: model.title,
                    unit_price: model.price * ARS_RATE,
                    quantity: 1,
                    productId: model.id,
                    userId: buyerId,
                    buyerEmail
                })
            });
            const data = await response.json();
            if (data.init_point) {
                setPreferenceId(data.init_point); // Reuse state
                window.location.href = data.init_point; // Auto redirect
            } else if (data.id) {
                // Fallback if only ID returned (shouldn't happen with new api)
                setPreferenceId(data.id);
            }
            else alert(t.payment.error_preference + ": " + (data.error || JSON.stringify(data)));
        } catch (e) {
            console.error(e);
            alert(t.payment.error_preference);
        } finally {
            setCreatingPreference(false);
        }
    };

    const handlePayPalApprove = async (_data: any, actions: any) => {
        return actions.order.capture().then(async (details: any) => {
            const { error } = await supabase.from('transactions').insert({
                buyer_id: user?.id,
                model_id: model.id,
                amount: model.price,
                platform_fee: model.price * 0.1,
                seller_earnings: model.price * 0.9,
                payment_method: 'paypal',
                status: 'completed',
                payment_id: details.id
            });
            if (!error) {
                setHasPurchased(true);
                alert(t.payment.success);
            }
        });
    };

    const handleDownload = async (overriddenUrl?: string) => {
        const filename = getDownloadFilename(model.title, model.file_path);
        const targetUrl = overriddenUrl || (model.is_imported && model.source_url ? model.source_url : signedUrl);

        if (targetUrl) {
            try {
                const response = await fetch(targetUrl);
                const blob = await response.blob();
                const url = URL.createObjectURL(blob);

                const a = document.createElement('a');
                a.href = url;
                a.download = filename;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                URL.revokeObjectURL(url);
            } catch (err) {
                console.error("Blob download failed, falling back to direct link", err);
                const a = document.createElement('a');
                a.href = targetUrl;
                a.download = filename;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
            }
            return;
        }

        const { data, error } = await supabase.storage.from('models').download(model.file_path);
        if (error) { alert("Download failed"); return; }
        if (data) {
            const url = URL.createObjectURL(data);
            const a = document.createElement('a');
            a.href = url;
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
        }
    };

    const [showPaymentModal, setShowPaymentModal] = useState(false);

    // Safe Render: Ensure model exists before accessing properties
    if (loading) return <div className="flex justify-center items-center h-96"><Loader2 className="animate-spin text-primary" size={48} /></div>;
    if (!model) return <div className="text-center p-12 text-xl">Model not found</div>;

    const isArgentina = profile?.country === 'Argentina' || !profile?.country;
    const inCart = hasItem(model.id);

    // Build media gallery: images + optional video + interactive 3D viewer
    type MediaItem =
        | { type: 'image'; url: string }
        | { type: 'video'; url: string }
        | { type: '3d'; url: string; filename: string };

    const rawImagePaths = [
        model.preview_path,
        ...(Array.isArray(model.preview_paths) ? model.preview_paths : []),
    ].filter((p): p is string => Boolean(p));

    const uniqueImagePaths = Array.from(new Set(rawImagePaths));
    const mediaItems: MediaItem[] = [];

    for (const path of uniqueImagePaths) {
        const url = getPreviewUrl(path);
        if (url) mediaItems.push({ type: 'image', url });
    }

    const videoUrl = getPreviewUrl(model.video_path);
    if (videoUrl) {
        mediaItems.push({ type: 'video', url: videoUrl });
    }

    const modelExt = (model.file_path || '').split('.').pop()?.toLowerCase() || '';
    const supports3DViewer = ['stl', 'obj', 'fbx', 'glb', 'gltf'].includes(modelExt);
    if (signedUrl && supports3DViewer) {
        mediaItems.push({ type: '3d', url: signedUrl, filename: model.file_path });
    }

    const safeIndex = activeMediaIndex < mediaItems.length ? activeMediaIndex : 0;
    const activeMedia = mediaItems[safeIndex];

    return (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-12">
            {/* Media Carousel & 3D Viewer Section */}
            <div className="lg:sticky lg:top-24 self-start space-y-3">
                <div className="relative h-[350px] lg:h-[540px] bg-black/40 rounded-xl shadow-2xl border border-white/10 overflow-hidden">
                    {activeMedia?.type === 'image' ? (
                        <img
                            src={activeMedia.url}
                            alt={model.title}
                            className="w-full h-full object-contain"
                        />
                    ) : activeMedia?.type === 'video' ? (
                        <video
                            key={activeMedia.url}
                            src={activeMedia.url}
                            controls
                            playsInline
                            className="w-full h-full object-contain bg-black"
                        />
                    ) : activeMedia?.type === '3d' ? (
                        <>
                            <ThreeViewer key={activeMedia.url} url={activeMedia.url} filename={activeMedia.filename} />
                            <div className="pointer-events-none absolute top-3 left-3 bg-black/70 backdrop-blur-sm border border-white/10 text-xs text-gray-200 px-2.5 py-1 rounded-full flex items-center gap-1.5">
                                <Box size={14} className="text-primary" />
                                <span>Visor 3D interactivo · Arrastrá para rotar</span>
                            </div>
                        </>
                    ) : (
                        <div className="w-full h-full bg-surface flex items-center justify-center text-gray-500 flex-col gap-4">
                            <ShoppingBag size={32} className="opacity-50" />
                            <p>3D Preview Unavailable</p>
                        </div>
                    )}

                    {mediaItems.length > 1 && (
                        <>
                            <button
                                type="button"
                                onClick={() => setActiveMediaIndex((safeIndex - 1 + mediaItems.length) % mediaItems.length)}
                                className="absolute left-3 top-1/2 -translate-y-1/2 bg-black/60 hover:bg-black/85 text-white p-2 rounded-full border border-white/10 transition-colors"
                                aria-label="Anterior"
                            >
                                <ChevronLeft size={20} />
                            </button>
                            <button
                                type="button"
                                onClick={() => setActiveMediaIndex((safeIndex + 1) % mediaItems.length)}
                                className="absolute right-3 top-1/2 -translate-y-1/2 bg-black/60 hover:bg-black/85 text-white p-2 rounded-full border border-white/10 transition-colors"
                                aria-label="Siguiente"
                            >
                                <ChevronRight size={20} />
                            </button>
                        </>
                    )}
                </div>

                {/* Thumbnail Strip */}
                {mediaItems.length > 1 && (
                    <div className="flex items-center gap-2 overflow-x-auto pb-1">
                        {mediaItems.map((item, idx) => {
                            const isActive = idx === safeIndex;
                            return (
                                <button
                                    key={`${item.type}-${idx}`}
                                    type="button"
                                    onClick={() => setActiveMediaIndex(idx)}
                                    className={`relative flex-shrink-0 w-16 h-16 rounded-lg overflow-hidden border-2 transition-all ${
                                        isActive
                                            ? 'border-primary ring-2 ring-primary/30'
                                            : 'border-white/10 opacity-70 hover:opacity-100'
                                    }`}
                                >
                                    {item.type === 'image' ? (
                                        <img src={item.url} alt="" className="w-full h-full object-cover bg-black" />
                                    ) : item.type === 'video' ? (
                                        <div className="w-full h-full bg-gray-900 flex flex-col items-center justify-center text-xs text-white gap-1">
                                            <Play size={18} className="text-primary" />
                                            <span className="text-[10px]">Video</span>
                                        </div>
                                    ) : (
                                        <div className="w-full h-full bg-gradient-to-br from-primary/25 to-black flex flex-col items-center justify-center text-xs text-white gap-1">
                                            <Box size={18} className="text-primary" />
                                            <span className="text-[10px] font-bold">3D</span>
                                        </div>
                                    )}
                                </button>
                            );
                        })}
                    </div>
                )}
            </div>

            {/* Info Section */}
            <div className="space-y-8">
                <div>
                    <h1 className="text-4xl font-bold mb-2">{model.title || 'Untitled Model'}</h1>

                    {/* Attribution / Author Info */}
                    <div className="space-y-1">
                        {model.is_imported ? (
                            <>
                                <div className="flex items-center space-x-2 text-gray-400">
                                    <UserIcon size={16} />
                                    <span>
                                        Original Author: <span className="text-white font-medium">{model.author_original || 'Unknown'}</span>
                                    </span>
                                </div>
                                <div className="flex items-center space-x-2 text-xs text-gray-500">
                                    <span>Source:</span>
                                    <a href={model.source_url} target="_blank" rel="noopener noreferrer" className="text-blue-400 hover:text-blue-300 underline truncate max-w-[200px]">
                                        {model.source_url}
                                    </a>
                                </div>
                                <div className="inline-flex items-center space-x-1 px-2 py-0.5 bg-blue-500/20 text-blue-400 text-xs rounded border border-blue-500/30 mt-1">
                                    <span>Auto-Imported</span>
                                </div>
                            </>
                        ) : (
                            <div className="flex items-center space-x-2 text-gray-400">
                                <UserIcon size={16} />
                                <span>{t.product.created_by} <span className="text-white font-medium">{model.profiles?.full_name || 'Unknown'}</span></span>
                            </div>
                        )}
                    </div>
                </div>

                <div className="bg-surface border border-white/10 rounded-xl p-6 space-y-4">
                    <div className="flex items-center justify-between">
                        <span className="text-3xl font-bold text-primary">
                            {model.price === 0 ? t.product.free :
                                (isArgentina ? `$${(model.price * ARS_RATE).toLocaleString('es-AR')} ARS` : `$${model.price} USD`)
                            }
                        </span>
                        <span className="text-xs font-mono px-2 py-1 bg-white/5 rounded border border-white/10">{model.license} {t.product.license}</span>
                    </div>

                    {/* Pay / Download Button based on Purchase Status */}
                    {model.price === 0 ? (
                        <button
                            onClick={() => handleDownload()} // Login Check inside handleDownload
                            className="w-full py-4 bg-green-600 hover:bg-green-700 text-white font-bold text-lg rounded-lg transition-all shadow-[0_0_20px_rgba(22,163,74,0.4)] hover:shadow-[0_0_30px_rgba(22,163,74,0.6)] flex items-center justify-center space-x-2"
                        >
                            <Package size={20} />
                            <span>Descarga Gratis</span>
                        </button>
                    ) : hasPurchased ? (
                        <button
                            onClick={() => handleDownload()}
                            className="w-full py-4 bg-green-600 hover:bg-green-700 text-white font-bold text-lg rounded-lg transition-all shadow-[0_0_20px_rgba(22,163,74,0.4)] hover:shadow-[0_0_30px_rgba(22,163,74,0.6)] flex items-center justify-center space-x-2"
                        >
                            <Package size={20} />
                            <span>Descargar Ahora (Comprado)</span>
                        </button>
                    ) : (
                            <div className="flex flex-col sm:flex-row gap-3">
                                <button
                                    onClick={() => setShowPaymentModal(true)}
                                    className="flex-1 py-4 bg-white text-black font-bold text-base rounded-lg hover:bg-gray-200 transition-colors flex items-center justify-center space-x-2"
                                >
                                    <CreditCard size={20} />
                                    <span>{t.product.pay || 'Comprar ahora'}</span>
                                </button>
                                <button
                                    onClick={() => {
                                        if (inCart) {
                                            openCart();
                                        } else {
                                            addItem({
                                                id: model.id,
                                                title: model.title,
                                                price: Number(model.price),
                                                preview_path: model.preview_path,
                                                category: model.category,
                                                license: model.license,
                                                file_path: model.file_path,
                                            });
                                        }
                                    }}
                                    className={`sm:w-52 py-4 font-bold text-base rounded-lg transition-colors flex items-center justify-center space-x-2 border ${
                                        inCart
                                            ? 'bg-emerald-600/20 border-emerald-500/50 text-emerald-300'
                                            : 'bg-primary/20 border-primary/50 text-white hover:bg-primary/30'
                                    }`}
                                >
                                    {inCart ? <Check size={20} /> : <ShoppingCart size={20} />}
                                    <span>{inCart ? 'Ver carrito' : 'Al carrito'}</span>
                                </button>
                            </div>
                    )}
                </div>

                <div className="space-y-4">
                    <h3 className="text-xl font-bold">Description</h3>
                    <p className="text-gray-300 leading-relaxed whitespace-pre-wrap">{model.description || 'No description available.'}</p>
                </div>

                {/* Payment Modal / Checkout Pop-up */}
                {showPaymentModal && (
                    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
                        <div className="bg-white text-black rounded-lg max-w-lg w-full shadow-2xl overflow-hidden animate-in fade-in zoom-in duration-200">

                            {/* Header */}
                            <div className="bg-gray-100 px-6 py-4 flex items-center justify-between border-b border-gray-200">
                                <h3 className="text-xl font-bold text-gray-800">Finalizar Compra</h3>
                                <button onClick={() => setShowPaymentModal(false)} className="text-gray-500 hover:text-black transition-colors text-2xl leading-none">&times;</button>
                            </div>

                            <div className="p-6 space-y-6">
                                {/* Order Summary */}
                                <div className="flex items-start space-x-4">
                                    <div className="w-16 h-16 sm:w-20 sm:h-20 bg-gray-200 rounded-md overflow-hidden flex-shrink-0 flex items-center justify-center">
                                        <Package className="text-gray-400 w-8 h-8 sm:w-10 sm:h-10" />
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <h4 className="font-bold text-lg leading-tight truncate">{model.title}</h4>
                                        <p className="text-sm text-gray-500 mt-1">Licencia: {model.license}</p>
                                    </div>
                                    <div className="text-right flex-shrink-0">
                                        {model.price === 0 ? (
                                            <div className="font-bold text-xl text-green-600">FREE</div>
                                        ) : (
                                            <>
                                                <div className="font-bold text-xl">${model.price} USD</div>
                                                <div className="text-sm text-gray-500">~ ${(model.price * ARS_RATE).toLocaleString('es-AR')} ARS</div>
                                            </>
                                        )}
                                    </div>
                                </div>

                                <hr className="border-gray-200" />

                                {/* Payment/Download Section */}
                                <div>
                                    <h4 className="font-medium text-gray-700 mb-3">
                                        {model.price === 0 ? "Descargar ahora" : "Selecciona método de pago"}
                                    </h4>

                                    <div className="space-y-3">
                                        {model.price === 0 ? (
                                            <button
                                                onClick={() => handleDownload()} // Checks for user
                                                className="w-full flex items-center justify-center p-4 bg-green-600 hover:bg-green-700 text-white rounded-lg transition-all shadow-md font-bold text-lg"
                                            >
                                                Descarga Gratis
                                            </button>
                                        ) : (
                                            <>
                                                {!user && (
                                                    <div className="space-y-1">
                                                        <label className="block text-xs font-medium text-gray-700">
                                                            Tu correo electrónico (sin registro ni clave)
                                                        </label>
                                                        <input
                                                            type="email"
                                                            value={guestEmail}
                                                            onChange={(e) => setGuestEmail(e.target.value)}
                                                            placeholder="tu@email.com"
                                                            className="w-full border border-gray-300 rounded-lg px-3 py-2.5 text-sm text-gray-900 focus:border-[#009EE3] focus:outline-none"
                                                        />
                                                    </div>
                                                )}

                                                {/* Mercado Pago Automatic Checkout (no bank data exposed) */}
                                                <div className="relative">
                                                    {!preferenceId ? (
                                                        <button
                                                            onClick={handleCreatePreference}
                                                            disabled={creatingPreference}
                                                            className="w-full flex items-center justify-between p-4 border-2 border-transparent bg-[#009EE3] hover:bg-[#008ED0] text-white rounded-lg transition-all shadow-md group"
                                                        >
                                                            <div className="flex items-center space-x-3">
                                                                <div className="bg-white/20 p-2 rounded hidden sm:block">
                                                                    <div className="w-6 h-6 flex items-center justify-center font-bold text-white text-xs">MP</div>
                                                                </div>
                                                                <div className="text-left">
                                                                    <div className="font-bold text-lg">Mercado Pago</div>
                                                                    <div className="text-xs text-blue-100 hidden sm:block">Descarga automática al aprobarse</div>
                                                                </div>
                                                            </div>
                                                            {creatingPreference ? <Loader2 className="animate-spin" /> : <span className="font-bold text-lg sm:text-xl">{formatArs(Number(model.price))}</span>}
                                                        </button>
                                                    ) : (
                                                        <a
                                                            href={preferenceId}
                                                            className="w-full flex items-center justify-between p-4 border-2 border-[#009EE3] bg-white hover:bg-blue-50 text-[#009EE3] rounded-lg transition-all shadow-md"
                                                        >
                                                            <span className="font-bold">Continuar a Mercado Pago &rarr;</span>
                                                        </a>
                                                    )}
                                                </div>

                                                {/* PayPal Button Container */}
                                                <div className="relative bg-[#003087]/5 rounded-lg border border-[#003087]/20 p-1">
                                                    <PayPalScriptProvider options={{ clientId: import.meta.env.VITE_PAYPAL_CLIENT_ID || "test", currency: "USD" }}>
                                                        <PayPalButtons
                                                            style={{ layout: "horizontal", color: "blue", height: 50, tagline: false, label: "pay" }}
                                                            createOrder={(_data, actions) => {
                                                                return actions.order.create({
                                                                    intent: "CAPTURE",
                                                                    purchase_units: [{
                                                                        amount: {
                                                                            value: model.price.toString(),
                                                                            currency_code: 'USD'
                                                                        }
                                                                    }]
                                                                });
                                                            }}
                                                            onApprove={handlePayPalApprove}
                                                        />
                                                    </PayPalScriptProvider>
                                                </div>
                                            </>
                                        )}
                                    </div>
                                </div>
                            </div>

                            {/* Footer */}
                            <div className="bg-gray-50 px-6 py-3 text-center border-t border-gray-200">
                                <p className="text-xs text-gray-500 flex items-center justify-center gap-1">
                                    <div className="w-2 h-2 bg-green-500 rounded-full"></div>
                                    Pagos procesados de forma segura con cifrado SSL.
                                </p>
                            </div>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}
