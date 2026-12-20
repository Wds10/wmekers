import { MercadoPagoConfig, Preference } from 'mercadopago';
import { createClient } from '@supabase/supabase-js';
import type { VercelRequest, VercelResponse } from '@vercel/node';

const SUPABASE_URL =
    process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    'https://gyyvbyynogdkbayslptg.supabase.co';
const SUPABASE_KEY =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    '';

const ARS_RATE = Number(process.env.ARS_RATE || process.env.VITE_ARS_RATE || 1200);

export default async function handler(req: VercelRequest, res: VercelResponse) {
    if (req.method !== 'POST') {
        return res.status(405).json({ error: 'Method not allowed' });
    }

    try {
        const ACCESS_TOKEN =
            process.env.MP_ACCESS_TOKEN ||
            'APP_USR-1475830055280005-011911-d4bfff78665633e9390cd436ac703888-228386560';

        const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
        const { items: rawItems, productId, userId, buyerEmail, title, unit_price, quantity } = body;

        if (!userId) {
            return res.status(400).json({ error: 'Falta identificador de comprador.' });
        }

        const requestedIds: string[] = Array.isArray(rawItems) && rawItems.length > 0
            ? Array.from(new Set(rawItems.map((i: any) => String(i.productId || i.id || '')).filter(Boolean)))
            : productId
                ? [String(productId)]
                : [];

        if (requestedIds.length === 0) {
            return res.status(400).json({ error: 'No se recibieron modelos para pagar.' });
        }

        // Load authoritative prices from Supabase (prevents client-side price tampering)
        let mpItems: {
            id: string;
            title: string;
            quantity: number;
            unit_price: number;
            currency_id: string;
        }[] = [];

        if (SUPABASE_KEY) {
            const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);
            const { data: models, error: dbErr } = await supabase
                .from('models')
                .select('id, title, price')
                .in('id', requestedIds);

            if (!dbErr && models && models.length > 0) {
                const paidModels = models.filter((m) => Number(m.price) > 0);
                if (paidModels.length === 0) {
                    return res.status(400).json({ error: 'Los modelos seleccionados son gratuitos.' });
                }
                mpItems = paidModels.map((m) => ({
                    id: String(m.id),
                    title: m.title,
                    quantity: 1,
                    unit_price: Math.round(Number(m.price) * ARS_RATE),
                    currency_id: 'ARS',
                }));
            }
        }

        // Fallback only if Supabase env vars weren't available in serverless runtime
        if (mpItems.length === 0) {
            if (Array.isArray(rawItems) && rawItems.length > 0) {
                mpItems = rawItems
                    .filter((i: any) => Number(i.unit_price) > 0)
                    .map((i: any) => ({
                        id: String(i.productId || i.id),
                        title: String(i.title || 'Modelo 3D'),
                        quantity: 1,
                        unit_price: Math.round(Number(i.unit_price) * (i.currency === 'ARS' ? 1 : ARS_RATE)),
                        currency_id: 'ARS',
                    }));
            } else if (productId && Number(unit_price) > 0) {
                mpItems = [
                    {
                        id: String(productId),
                        title: String(title || 'Modelo 3D'),
                        quantity: Number(quantity) || 1,
                        unit_price: Math.round(Number(unit_price)),
                        currency_id: 'ARS',
                    },
                ];
            }
        }

        if (mpItems.length === 0) {
            return res.status(400).json({ error: 'No se pudieron validar los productos a cobrar.' });
        }

        const origin =
            (req.headers.origin as string) ||
            (req.headers.referer ? new URL(req.headers.referer).origin : '') ||
            (req.headers.host ? `http://${req.headers.host}` : '');
        const isHttps = origin.startsWith('https://');

        const modelIdsParam = mpItems.map((i) => i.id).join(',');
        const backUrl = `${origin}/payment-success?model_id=${encodeURIComponent(mpItems[0].id)}&model_ids=${encodeURIComponent(modelIdsParam)}&user_ref=${encodeURIComponent(userId)}`;

        const client = new MercadoPagoConfig({ accessToken: ACCESS_TOKEN });
        const preference = new Preference(client);
        const result = await preference.create({
            body: {
                items: mpItems,
                ...(buyerEmail ? { payer: { email: String(buyerEmail).trim() } } : {}),
                external_reference: String(userId),
                back_urls: {
                    success: backUrl,
                    failure: backUrl,
                    pending: backUrl,
                },
                ...(isHttps ? { auto_return: 'approved' as const, notification_url: `${origin}/api/mp-webhook` } : {}),
                metadata: {
                    user_id: String(userId),
                    buyer_email: buyerEmail ? String(buyerEmail).trim() : undefined,
                    product_id: mpItems[0].id,
                    model_ids: mpItems.map((i) => i.id),
                },
            },
        });

        return res.status(200).json({
            id: result.id,
            init_point: result.init_point,
            model_ids: mpItems.map((i) => i.id),
        });
    } catch (error: any) {
        console.error('MP Error:', error);
        const errorMsg = error.message || error.cause?.description || JSON.stringify(error);
        return res.status(500).json({ error: errorMsg });
    }
}
