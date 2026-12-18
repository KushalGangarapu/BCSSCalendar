import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import compression from 'compression';
import apiRoutes from './routes/api';

export const createApp = () => {
    const app = express();
    app.disable('x-powered-by');
    app.set('trust proxy', 1);

    const rawFrontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
    const allowedOrigins = rawFrontendUrl.split(',').map((url) => url.trim().replace(/\/$/, ''));

    // Standard non-breaking security headers (kept cross-origin safe for Vercel/SSE/ICS)
    app.use((_req, res, next) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
        res.setHeader('X-Frame-Options', 'DENY');
        next();
    });

    app.use(compression({
        filter: (req, res) => {
            if (req.headers.accept?.includes('text/event-stream') || req.path?.includes('/sync/stream') || req.originalUrl?.includes('/sync/stream')) {
                return false;
            }
            return compression.filter(req, res);
        }
    }));
    app.use(express.json({ limit: '100kb' }));
    app.use(cookieParser());
    app.use(cors({
        origin: (origin, callback) => {
            if (!origin) return callback(null, true);
            const normalized = origin.replace(/\/$/, '');
            if (allowedOrigins.includes(normalized) || allowedOrigins.includes('*') || process.env.NODE_ENV !== 'production') {
                return callback(null, true);
            }
            return callback(new Error(`Origin ${origin} not allowed by CORS`));
        },
        credentials: true,
    }));

    // Reject cross-site simple-form POST/PUT/DELETE CSRF attempts against cookie auth
    app.use('/api', (req, res, next) => {
        if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
            return next();
        }
        const secFetchSite = req.headers['sec-fetch-site'];
        if (secFetchSite === 'cross-site' && !allowedOrigins.includes('*')) {
            const origin = typeof req.headers.origin === 'string' ? req.headers.origin.replace(/\/$/, '') : '';
            if (!origin || !allowedOrigins.includes(origin)) {
                res.status(403).json({ error: 'Cross-site state-changing requests are not allowed' });
                return;
            }
        }
        const ct = (req.headers['content-type'] || '').toLowerCase();
        if (
            ct.startsWith('application/x-www-form-urlencoded') ||
            ct.startsWith('multipart/form-data') ||
            ct.startsWith('text/plain')
        ) {
            res.status(415).json({ error: 'Unsupported Media Type' });
            return;
        }
        next();
    });

    app.use('/api', apiRoutes);

    app.get('/', (_req, res) => {
        res.send('BCSS Calendar API is running');
    });

    return app;
};
