import { MercadoPagoConfig, Payment } from 'mercadopago';
import { createClient } from '@supabase/supabase-js';
import type { VercelRequest, VercelResponse } from '@vercel/node';

const SUPABASE_URL =
    process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    'https://gyyvbyynogdkbayslptg.supabase.co';
const SUPABASE_SERVICE_ROLE_KEY =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    '';

const MP_ACCESS_TOKEN =
    process.env.MP_ACCESS_TOKEN ||
    'APP_USR-1475830055280005-011911-d4bfff78665633e9390cd436ac703888-228386560';

const client = new MercadoPagoConfig({ accessToken: MP_ACCESS_TOKEN });

export default async function handler(req: VercelRequest, res: VercelResponse) {
    if (req.method === 'GET') {
        return res.status(200).json({ ok: true, service: 'mp-webhook' });
    }
    if (req.method !== 'POST') {
        return res.status(405).json({ error: 'Method not allowed' });
    }

    try {
        const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
        const topic = body.type || body.topic || req.query.type || req.query.topic;
        const paymentId = body.data?.id || body.resource || req.query['data.id'] || req.query.id;

        if (topic !== 'payment' || !paymentId) {
            return res.status(200).json({ received: true, ignored: true });
        }

        const payment = new Payment(client);
        const paymentData = await payment.get({ id: String(paymentId) });

        if (paymentData.status !== 'approved') {
            return res.status(200).json({ received: true, status: paymentData.status });
        }

        const metadata = (paymentData.metadata || {}) as any;
        const userId = paymentData.external_reference || metadata.user_id;
        const modelIds: string[] = Array.isArray(metadata.model_ids)
            ? metadata.model_ids.map(String)
            : metadata.product_id
                ? [String(metadata.product_id)]
                : [];

        if (!userId || modelIds.length === 0 || !SUPABASE_SERVICE_ROLE_KEY) {
            return res.status(200).json({ received: true, skipped: true });
        }

        const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
        const { data: models } = await supabaseAdmin
            .from('models')
            .select('id, price')
            .in('id', modelIds);

        if (models && models.length > 0) {
            for (const model of models) {
                const txPaymentId = models.length === 1 ? String(paymentId) : `${paymentId}_${model.id}`;
                await supabaseAdmin.from('transactions').upsert(
                    {
                        buyer_id: userId,
                        model_id: model.id,
                        amount: model.price,
                        platform_fee: Number(model.price) * 0.1,
                        seller_earnings: Number(model.price) * 0.9,
                        payment_method: 'mercadopago',
                        status: 'completed',
                        payment_id: txPaymentId,
                        updated_at: new Date().toISOString(),
                    },
                    { onConflict: 'payment_id' }
                );
            }
        }

        return res.status(200).json({ received: true, verified: true, count: models?.length || 0 });
    } catch (error: any) {
        console.error('Webhook Error:', error);
        return res.status(200).json({ received: true, error: error.message });
    }
}
