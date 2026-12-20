import { MercadoPagoConfig, MerchantOrder, Payment } from 'mercadopago';
import { createClient } from '@supabase/supabase-js';
import type { VercelRequest, VercelResponse } from '@vercel/node';

const SUPABASE_URL =
    process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    'https://gyyvbyynogdkbayslptg.supabase.co';
const SUPABASE_SERVICE_ROLE_KEY =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imd5eXZieXlub2dka2JheXNscHRnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Njg1NzEyMDIsImV4cCI6MjA4NDE0NzIwMn0.VWNz5NIjYusIBBlCl94DHgug6TQiP_hjYhFEpwDdo0c';

const MP_ACCESS_TOKEN =
    process.env.MP_ACCESS_TOKEN ||
    'APP_USR-1475830055280005-011911-d4bfff78665633e9390cd436ac703888-228386560';

const client = new MercadoPagoConfig({ accessToken: MP_ACCESS_TOKEN });

export default async function handler(req: VercelRequest, res: VercelResponse) {
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,PATCH,DELETE,POST,PUT');

    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }
    if (req.method !== 'POST') {
        return res.status(405).json({ error: 'Method not allowed' });
    }

    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    const cleanParam = (v: any) => {
        const s = String(v ?? '').trim();
        return !s || s === 'null' || s === 'undefined' ? '' : s;
    };

    const rawPaymentId = cleanParam(body.paymentId);
    const rawMerchantOrderId = cleanParam(body.merchantOrderId);
    const rawUserRef = cleanParam(body.userRef);
    const modelId = cleanParam(body.modelId);
    const modelIds = Array.isArray(body.modelIds) ? body.modelIds.map(cleanParam).filter(Boolean) : [];

    if (!rawPaymentId && !rawMerchantOrderId && !rawUserRef) {
        return res.status(400).json({ error: 'No se encontró identificador del pago en el retorno.' });
    }

    try {
        const paymentApi = new Payment(client);
        let paymentData: any = null;

        // 1. Try direct Payment lookup if we have a numeric paymentId
        if (rawPaymentId && /^\d+$/.test(rawPaymentId)) {
            try {
                paymentData = await paymentApi.get({ id: rawPaymentId });
            } catch (err) {
                console.warn('Direct payment.get failed, trying MerchantOrder/search fallback:', err);
            }
        }

        // 2. Fallback: look up MerchantOrder (mobile MP often redirects with merchant_order_id and payment_id=null)
        if (!paymentData && rawMerchantOrderId && /^\d+$/.test(rawMerchantOrderId)) {
            try {
                const moApi = new MerchantOrder(client);
                const moData = await moApi.get({ merchantOrderId: rawMerchantOrderId });
                const approvedInMo =
                    moData.payments?.find((p: any) => p.status === 'approved') ||
                    moData.payments?.[0];
                if (approvedInMo?.id) {
                    paymentData = await paymentApi.get({ id: String(approvedInMo.id) });
                }
            } catch (err) {
                console.warn('MerchantOrder fallback failed:', err);
            }
        }

        // 3. Fallback: search latest approved payment by external_reference (userRef)
        if (!paymentData && rawUserRef) {
            try {
                const searchRes = await paymentApi.search({
                    options: {
                        external_reference: rawUserRef,
                        sort: 'date_created',
                        criteria: 'desc',
                        limit: 5,
                    },
                });
                const approved = searchRes.results?.find((p: any) => p.status === 'approved');
                if (approved) paymentData = approved;
            } catch (err) {
                console.warn('Payment.search fallback failed:', err);
            }
        }

        if (!paymentData) {
            return res.status(400).json({
                error: 'Todavía estamos confirmando tu pago con Mercado Pago. Esperá unos segundos y tocá reintentar.',
            });
        }

        if (paymentData.status !== 'approved') {
            return res.status(400).json({
                error: paymentData.status === 'pending' || paymentData.status === 'in_process'
                    ? 'Tu pago está pendiente de acreditación. Apenas se apruebe se habilita la descarga.'
                    : 'El pago no fue aprobado todavía.',
                status: paymentData.status,
                detail: paymentData.status_detail,
            });
        }

        const resolvedPaymentId = String(paymentData.id);

        const metadata = (paymentData.metadata || {}) as any;
        const userId = paymentData.external_reference || metadata.user_id;
        if (!userId) {
            return res.status(400).json({ error: 'Payment missing user reference' });
        }

        // Derive authoritative model IDs from MP metadata first (prevents tampering)
        const metadataIds: string[] = Array.isArray(metadata.model_ids)
            ? metadata.model_ids.map(String)
            : metadata.product_id
                ? [String(metadata.product_id)]
                : [];

        const requestedIds: string[] = Array.isArray(modelIds) && modelIds.length > 0
            ? modelIds.map(String)
            : modelId
                ? [String(modelId)]
                : [];

        const resolvedIds = Array.from(
            new Set(metadataIds.length > 0 ? metadataIds : requestedIds)
        ).filter(Boolean);

        if (resolvedIds.length === 0) {
            return res.status(400).json({ error: 'No se encontraron modelos asociados al pago.' });
        }

        const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

        const { data: models, error: modelError } = await supabaseAdmin
            .from('models')
            .select('id, title, price, file_path, seller_id, preview_path')
            .in('id', resolvedIds);

        if (modelError || !models || models.length === 0) {
            throw new Error('Model(s) not found');
        }

        const downloads: {
            modelId: string;
            title: string;
            price: number;
            signedUrl: string;
            filename: string;
        }[] = [];

        for (const model of models) {
            const txPaymentId = models.length === 1 ? resolvedPaymentId : `${resolvedPaymentId}_${model.id}`;
            // transactions.buyer_id is UUID; only upsert when userId is a valid UUID
            const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(userId));
            if (isUuid) {
                const { error: txError } = await supabaseAdmin
                    .from('transactions')
                    .upsert(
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

                if (txError) {
                    console.error('DB upsert warning (proceeding to download):', txError);
                }
            }

            let signedUrl = '';
            try {
                const { data: signData, error: signError } = await supabaseAdmin.storage
                    .from('models')
                    .createSignedUrl(model.file_path, 3600);
                if (signError) throw signError;
                signedUrl = signData.signedUrl;
            } catch {
                signedUrl = `${SUPABASE_URL}/storage/v1/object/public/models/${model.file_path}`;
            }

            downloads.push({
                modelId: model.id,
                title: model.title,
                price: Number(model.price),
                signedUrl,
                filename: model.file_path.split('/').pop() || `${model.id}.stl`,
            });
        }

        const primary = downloads[0];
        return res.status(200).json({
            success: true,
            downloads,
            signedUrl: primary.signedUrl,
            filename: primary.filename,
            model: models[0],
            models,
            message: 'Purchase verified and recorded',
        });
    } catch (error: any) {
        console.error('Verification Error:', error);
        return res.status(500).json({ error: error.message || 'Internal Server Error' });
    }
}
