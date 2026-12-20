import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

function localApiPlugin(): Plugin {
    return {
        name: 'local-vercel-api',
        configureServer(server) {
            const env = loadEnv('development', process.cwd(), '');
            for (const [k, v] of Object.entries(env)) {
                if (!process.env[k]) process.env[k] = v;
            }

            server.middlewares.use(async (req, res, next) => {
                if (!req.url?.startsWith('/api/')) return next();

                const route = req.url.split('?')[0].replace(/^\/api\//, '');
                if (!['create-preference', 'verify-payment', 'mp-webhook'].includes(route)) {
                    return next();
                }

                try {
                    const chunks: Buffer[] = [];
                    for await (const chunk of req) {
                        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
                    }
                    const rawBody = Buffer.concat(chunks).toString('utf8');
                    let parsedBody: any = {};
                    if (rawBody) {
                        try {
                            parsedBody = JSON.parse(rawBody);
                        } catch {
                            parsedBody = rawBody;
                        }
                    }

                    const mod = await server.ssrLoadModule(`/api/${route}.ts`);
                    const fakeReq: any = {
                        method: req.method,
                        headers: req.headers,
                        body: parsedBody,
                        query: Object.fromEntries(new URL(req.url, 'http://localhost').searchParams),
                    };
                    const fakeRes: any = {
                        statusCode: 200,
                        setHeader: (k: string, v: string) => res.setHeader(k, v),
                        status: (code: number) => {
                            fakeRes.statusCode = code;
                            res.statusCode = code;
                            return fakeRes;
                        },
                        json: (data: any) => {
                            res.setHeader('Content-Type', 'application/json');
                            res.end(JSON.stringify(data));
                            return fakeRes;
                        },
                        end: (data?: any) => {
                            res.end(data);
                            return fakeRes;
                        },
                    };

                    await mod.default(fakeReq, fakeRes);
                } catch (err: any) {
                    console.error('Local API error:', err);
                    res.statusCode = 500;
                    res.setHeader('Content-Type', 'application/json');
                    res.end(JSON.stringify({ error: err?.message || 'Local API error' }));
                }
            });
        },
    };
}

// https://vite.dev/config/
export default defineConfig({
    plugins: [react(), localApiPlugin()],
});
