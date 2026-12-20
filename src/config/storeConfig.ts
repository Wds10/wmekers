import { supabase } from '../lib/supabase';

const rawArsRate = Number(import.meta.env.VITE_ARS_RATE);
export const ARS_RATE = Number.isFinite(rawArsRate) && rawArsRate > 0 ? rawArsRate : 1200;

export const STORE_CONFIG = {
    name: import.meta.env.VITE_STORE_NAME || 'W3D Market',
    mpAlias: (import.meta.env.VITE_MP_ALIAS || '').trim(),
    mpCbu: (import.meta.env.VITE_MP_CBU || '').trim(),
    mpHolder: (import.meta.env.VITE_MP_HOLDER || 'W3D Market').trim(),
    whatsappNumber: (import.meta.env.VITE_WHATSAPP_NUMBER || '').replace(/\D/g, ''),
    platformFeeRate: 0.1,
};

export function hasTransferConfigured(): boolean {
    return Boolean(STORE_CONFIG.mpAlias || STORE_CONFIG.mpCbu);
}

export function formatArs(usdPrice: number): string {
    return `$${Math.round(usdPrice * ARS_RATE).toLocaleString('es-AR')} ARS`;
}

export function formatUsd(usdPrice: number): string {
    return `$${Number(usdPrice).toFixed(usdPrice % 1 === 0 ? 0 : 2)} USD`;
}

export function getPreviewUrl(previewPath?: string | null): string | null {
    if (!previewPath) return null;
    if (previewPath.startsWith('http')) return previewPath;
    return supabase.storage.from('previews').getPublicUrl(previewPath).data.publicUrl;
}

export function getDownloadFilename(title: string, filePath?: string | null): string {
    const cleanTitle = (title || 'modelo_3d')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '') || 'modelo_3d';

    const extMatch = filePath?.match(/\.([a-z0-9]+)(?:\?.*)?$/i);
    const ext = extMatch ? extMatch[1].toLowerCase() : 'stl';
    return `${cleanTitle}.${ext}`;
}

export function isMobileDevice(): boolean {
    if (typeof window === 'undefined') return false;
    return /Android|iPhone|iPad|iPod|IEMobile|Opera Mini/i.test(navigator.userAgent) || window.innerWidth < 768;
}

export function getOrCreateBuyerId(authUserId?: string | null): string {
    if (authUserId) return authUserId;
    const key = 'w3d_guest_buyer_uuid';
    try {
        const existing = localStorage.getItem(key);
        if (existing && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(existing)) {
            return existing;
        }
        const generated =
            typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
                ? crypto.randomUUID()
                : '00000000-0000-4000-8000-' + Math.random().toString(16).slice(2, 14).padEnd(12, '0');
        localStorage.setItem(key, generated);
        return generated;
    } catch {
        return '00000000-0000-4000-8000-000000000000';
    }
}

export function buildWhatsAppOrderUrl(params: {
    items: { title: string; price: number }[];
    totalUsd: number;
    buyerEmail?: string | null;
    orderRef: string;
}): string | null {
    if (!STORE_CONFIG.whatsappNumber) return null;
    const itemLines = params.items
        .map((i) => `• ${i.title} (${formatArs(i.price)})`)
        .join('\n');
    const message = [
        `Hola! Acabo de realizar una transferencia en *${STORE_CONFIG.name}*.`,
        `Pedido: #${params.orderRef}`,
        params.buyerEmail ? `Cuenta: ${params.buyerEmail}` : '',
        '',
        'Archivos:',
        itemLines,
        '',
        `Total: ${formatArs(params.totalUsd)}`,
        'Adjunto comprobante para liberar la descarga.',
    ]
        .filter(Boolean)
        .join('\n');

    return `https://wa.me/${STORE_CONFIG.whatsappNumber}?text=${encodeURIComponent(message)}`;
}
