import { useEffect, useState } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { Download, Loader2, CheckCircle, AlertTriangle, Package, RefreshCw } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useCart } from '../context/CartContext';
import { getDownloadFilename } from '../config/storeConfig';

interface DownloadItem {
    modelId: string;
    title: string;
    price: number;
    signedUrl: string;
    filename: string;
}

export default function PaymentSuccess() {
    const [searchParams] = useSearchParams();
    const navigate = useNavigate();
    const { clearCart } = useCart();

    const [status, setStatus] = useState<'verifying' | 'approved' | 'rejected'>('verifying');
    const [downloads, setDownloads] = useState<DownloadItem[]>([]);
    const [message, setMessage] = useState('Verificando pago...');
    const [modelInfo, setModelInfo] = useState<{ title: string; price: number } | null>(null);

    const cleanParam = (v: string | null) => {
        if (!v || v === 'null' || v === 'undefined') return null;
        return v;
    };

    const paymentId = cleanParam(searchParams.get('payment_id')) || cleanParam(searchParams.get('collection_id'));
    const merchantOrder = cleanParam(searchParams.get('merchant_order_id'));
    const userRef = cleanParam(searchParams.get('user_ref')) || cleanParam(searchParams.get('external_reference'));
    const modelId = cleanParam(searchParams.get('model_id')) || localStorage.getItem('last_model_id');
    const modelIdsParam = cleanParam(searchParams.get('model_ids'));
    const paymentStatus =
        cleanParam(searchParams.get('payment_status')) ||
        cleanParam(searchParams.get('status')) ||
        cleanParam(searchParams.get('collection_status'));

    const resolvedModelIds = (() => {
        if (modelIdsParam) return modelIdsParam.split(',').filter(Boolean);
        try {
            const cached = JSON.parse(localStorage.getItem('last_model_ids') || '[]');
            if (Array.isArray(cached) && cached.length > 0) return cached;
        } catch {
            // ignore
        }
        return modelId ? [modelId] : [];
    })();

    useEffect(() => {
        const fetchModelInfo = async () => {
            if (modelId) {
                const { data } = await supabase
                    .from('models')
                    .select('title, price')
                    .eq('id', modelId)
                    .single();
                if (data) setModelInfo(data);
            }
        };
        fetchModelInfo();
    }, [modelId]);

    const triggerDownload = (url: string, filename: string) => {
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
    };

    useEffect(() => {
        const verify = async () => {
            if (paymentStatus === 'failure' || paymentStatus === 'rejected') {
                setStatus('rejected');
                setMessage('El pago fue rechazado. Intenta con otro medio de pago.');
                return;
            }

            if (!paymentId && !merchantOrder && !userRef) {
                setStatus('rejected');
                setMessage('No se encontró información del pago.');
                return;
            }

            try {
                const response = await fetch('/api/verify-payment', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        paymentId: paymentId || '',
                        merchantOrderId: merchantOrder || '',
                        userRef: userRef || '',
                        modelId,
                        modelIds: resolvedModelIds,
                    }),
                });

                const result = await response.json();

                if (response.ok && result.success) {
                    setStatus('approved');
                    clearCart();
                    localStorage.removeItem('last_model_ids');

                    const items: DownloadItem[] =
                        Array.isArray(result.downloads) && result.downloads.length > 0
                            ? result.downloads
                            : result.signedUrl && modelId
                                ? [
                                      {
                                          modelId,
                                          title: result.model?.title || modelInfo?.title || 'Modelo 3D',
                                          price: Number(result.model?.price || 0),
                                          signedUrl: result.signedUrl,
                                          filename: result.filename || `model_${modelId}.stl`,
                                      },
                                  ]
                                : [];

                    setDownloads(items);

                    // Client-side backup write for transactions if backend used anon key
                    const { data: { user } } = await supabase.auth.getUser();
                    if (user && items.length > 0) {
                        for (const item of items) {
                            const txPaymentId = items.length === 1 ? String(paymentId) : `${paymentId}_${item.modelId}`;
                            await supabase.from('transactions').upsert(
                                {
                                    buyer_id: user.id,
                                    model_id: item.modelId,
                                    amount: item.price,
                                    platform_fee: item.price * 0.1,
                                    seller_earnings: item.price * 0.9,
                                    payment_method: 'mercadopago',
                                    status: 'completed',
                                    payment_id: txPaymentId,
                                    updated_at: new Date().toISOString(),
                                },
                                { onConflict: 'payment_id' }
                            );
                            if (item.signedUrl) {
                                localStorage.setItem(`purchased_${item.modelId}`, item.signedUrl);
                            }
                        }
                    }

                    // Auto-download when it's a single file
                    if (items.length === 1 && items[0].signedUrl) {
                        setTimeout(() => {
                            triggerDownload(
                                items[0].signedUrl,
                                getDownloadFilename(items[0].title, items[0].filename)
                            );
                        }, 1200);
                    }
                } else if (paymentStatus === 'approved') {
                    setStatus('approved');
                    clearCart();
                    setMessage('Pago aprobado. Si no ves el enlace, revisá tu biblioteca en Perfil.');
                } else {
                    setStatus('rejected');
                    setMessage(result.error || 'Verificación de pago fallida.');
                }
            } catch {
                if (paymentStatus === 'approved') {
                    setStatus('approved');
                    clearCart();
                    setMessage('Pago exitoso. Error de conexión al generar descarga. Revisá tu Perfil.');
                } else {
                    setStatus('rejected');
                    setMessage('Error del servidor verificando el pago.');
                }
            }
        };

        if (status === 'verifying') {
            verify();
        }
    }, [modelId, paymentId, merchantOrder, paymentStatus]);

    const handleRetry = () => {
        if (modelId) {
            navigate(`/model/${modelId}`);
        } else {
            navigate('/');
        }
    };

    return (
        <div className="min-h-[60vh] flex items-center justify-center p-4">
            <div className="max-w-lg w-full bg-surface border border-white/10 rounded-2xl p-6 sm:p-8 shadow-2xl text-center space-y-6">
                {status === 'verifying' && (
                    <>
                        <Loader2 className="w-16 h-16 text-primary animate-spin mx-auto" />
                        <h2 className="text-2xl font-bold">Verificando Pago...</h2>
                        <p className="text-gray-400">Por favor espera un momento.</p>
                    </>
                )}

                {status === 'approved' && (
                    <>
                        <div className="w-20 h-20 bg-green-500/20 rounded-full flex items-center justify-center mx-auto ring-4 ring-green-500/10">
                            <CheckCircle className="w-10 h-10 text-green-500" />
                        </div>
                        <div>
                            <h2 className="text-2xl font-bold text-green-400">Pago exitoso</h2>
                            <p className="text-sm text-gray-400 mt-1">
                                Tus archivos ya quedaron guardados en tu biblioteca de Perfil.
                            </p>
                        </div>

                        {downloads.length > 0 ? (
                            <div className="space-y-3 text-left">
                                {downloads.map((item) => {
                                    const safeName = getDownloadFilename(item.title, item.filename);
                                    return (
                                        <div
                                            key={item.modelId}
                                            className="bg-white/5 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center gap-3 border border-white/10"
                                        >
                                            <div className="flex items-center gap-3 flex-1 min-w-0">
                                                <div className="w-12 h-12 bg-green-500/10 rounded-lg flex items-center justify-center flex-shrink-0">
                                                    <Package className="text-green-400 w-6 h-6" />
                                                </div>
                                                <div className="min-w-0">
                                                    <h3 className="font-bold text-base truncate">{item.title}</h3>
                                                    <p className="text-xs text-green-400 truncate">{safeName}</p>
                                                </div>
                                            </div>
                                            <button
                                                onClick={() => triggerDownload(item.signedUrl, safeName)}
                                                className="py-2.5 px-4 bg-green-600 hover:bg-green-700 text-white font-bold rounded-xl shadow-lg transition-all flex items-center justify-center gap-2 text-sm flex-shrink-0"
                                            >
                                                <Download size={18} />
                                                <span>Descargar archivo</span>
                                            </button>
                                        </div>
                                    );
                                })}
                            </div>
                        ) : (
                            <div className="text-sm text-gray-300 bg-white/5 rounded-xl p-4 border border-white/10">
                                {message}
                            </div>
                        )}

                        <div className="flex flex-col sm:flex-row gap-3 justify-center pt-2">
                            <button
                                onClick={() => navigate('/profile')}
                                className="px-5 py-2.5 bg-white/10 hover:bg-white/20 text-white rounded-xl text-sm font-medium transition-colors"
                            >
                                Ir a Mi Biblioteca
                            </button>
                            <button
                                onClick={() => navigate('/')}
                                className="px-5 py-2.5 text-sm text-gray-400 hover:text-white underline"
                            >
                                Seguir explorando
                            </button>
                        </div>
                    </>
                )}

                {status === 'rejected' && (
                    <>
                        <div className="w-20 h-20 bg-red-500/20 rounded-full flex items-center justify-center mx-auto ring-4 ring-red-500/10">
                            <AlertTriangle className="w-10 h-10 text-red-500" />
                        </div>
                        <h2 className="text-2xl font-bold text-red-400">Pago rechazado</h2>

                        {modelInfo && (
                            <div className="bg-white/5 rounded-xl p-4 flex gap-4 text-left border border-red-500/20 items-center w-full">
                                <div className="w-14 h-14 bg-red-500/10 rounded-lg flex items-center justify-center flex-shrink-0">
                                    <Package className="text-red-400 w-7 h-7" />
                                </div>
                                <div className="flex-1 min-w-0">
                                    <h3 className="font-bold text-base truncate">{modelInfo.title}</h3>
                                    <p className="text-xs text-red-400">No se completó el pago</p>
                                </div>
                            </div>
                        )}

                        <p className="text-gray-400 text-sm">{message}</p>

                        <button
                            onClick={handleRetry}
                            className="w-full py-3.5 bg-white text-black font-bold text-base rounded-xl hover:bg-gray-200 transition-colors flex items-center justify-center gap-2"
                        >
                            <RefreshCw size={20} />
                            <span>Pagar nuevamente</span>
                        </button>
                    </>
                )}
            </div>
        </div>
    );
}
