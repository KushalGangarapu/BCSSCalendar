import { Request, Response } from 'express';
import { prisma } from '../prismaClient';
import { getVapidConfig, sendPushNotificationsToTargets } from '../utils/pushService';

const MAX_FOLLOWED_CLUBS = 200;

const isPrivateIpv4 = (a: number, b: number): boolean => {
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 192 && b === 168) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
};

const isPrivateOrLocalHost = (hostname: string): boolean => {
    const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (
        h === 'localhost' ||
        h.endsWith('.localhost') ||
        h.endsWith('.local') ||
        h.endsWith('.internal') ||
        h === '::1' ||
        h === '::' ||
        h === '0.0.0.0' ||
        /^fe[89ab][0-9a-f]:/i.test(h) ||
        /^f[cd][0-9a-f]{2}:/i.test(h)
    ) {
        return true;
    }
    const ipv4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (ipv4) {
        return isPrivateIpv4(Number(ipv4[1]), Number(ipv4[2]));
    }
    // Node's URL parser normalizes ::ffff:127.0.0.1 to ::ffff:7f00:1 (hex form)
    const mappedHex = h.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
    if (mappedHex && mappedHex[1]) {
        const hi = parseInt(mappedHex[1], 16);
        const a = (hi >> 8) & 0xff;
        const b = hi & 0xff;
        return isPrivateIpv4(a, b);
    }
    const mappedDotted = h.match(/^::ffff:(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/i);
    if (mappedDotted) {
        return isPrivateIpv4(Number(mappedDotted[1]), Number(mappedDotted[2]));
    }
    return false;
};

const isValidPushEndpoint = (value: unknown): value is string => {
    if (typeof value !== 'string' || value.length > 2048) return false;
    try {
        const parsed = new URL(value);
        if (parsed.username || parsed.password) return false;
        const isProd = process.env.NODE_ENV === 'production';

        if (parsed.protocol === 'http:') {
            return !isProd && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
        }
        if (parsed.protocol !== 'https:') return false;
        if (parsed.port && parsed.port !== '443') return false;
        if (!parsed.hostname.includes('.')) return false;
        if (isPrivateOrLocalHost(parsed.hostname)) return false;
        return true;
    } catch {
        return false;
    }
};

const normalizeFollowedClubs = (raw: unknown): string[] => {
    if (!Array.isArray(raw)) return [];
    const seen = new Set<string>();
    for (const item of raw) {
        if (typeof item === 'string' && item.trim() && item.trim().length <= 128) {
            seen.add(item.trim());
            if (seen.size >= MAX_FOLLOWED_CLUBS) break;
        }
    }
    return Array.from(seen);
};

const isMissingTableError = (err: unknown): boolean =>
    (err as { code?: string })?.code === 'P2021';

export const getVapidPublicKey = (_req: Request, res: Response) => {
    const cfg = getVapidConfig();
    res.json({
        enabled: Boolean(cfg),
        publicKey: cfg?.publicKey || null,
    });
};

export const subscribePush = async (req: Request, res: Response) => {
    const { endpoint, keys, followedClubs, notifyHolidays, notifyClubs } = req.body ?? {};
    if (!isValidPushEndpoint(endpoint)) {
        res.status(400).json({ error: 'Invalid push subscription endpoint' });
        return;
    }
    if (
        !keys ||
        typeof keys.p256dh !== 'string' ||
        !keys.p256dh.trim() ||
        keys.p256dh.length > 512 ||
        typeof keys.auth !== 'string' ||
        !keys.auth.trim() ||
        keys.auth.length > 512
    ) {
        res.status(400).json({ error: 'Invalid or missing push encryption keys (p256dh, auth)' });
        return;
    }

    const cleanP256dh = keys.p256dh.trim();
    const cleanAuth = keys.auth.trim();

    try {
        const sub = await prisma.pushSubscription.upsert({
            where: { endpoint },
            create: {
                endpoint,
                p256dh: cleanP256dh,
                auth: cleanAuth,
                followedClubs: normalizeFollowedClubs(followedClubs),
                notifyHolidays: typeof notifyHolidays === 'boolean' ? notifyHolidays : true,
                notifyClubs: typeof notifyClubs === 'boolean' ? notifyClubs : true,
            },
            update: {
                p256dh: cleanP256dh,
                auth: cleanAuth,
                ...(followedClubs !== undefined ? { followedClubs: normalizeFollowedClubs(followedClubs) } : {}),
                ...(typeof notifyHolidays === 'boolean' ? { notifyHolidays } : {}),
                ...(typeof notifyClubs === 'boolean' ? { notifyClubs } : {}),
            },
        });
        res.status(201).json({ ok: true, id: sub.id });
    } catch (err) {
        if (isMissingTableError(err)) {
            res.status(503).json({ error: 'Push notifications database table has not been initialized yet' });
            return;
        }
        console.error('Error saving push subscription:', err);
        res.status(500).json({ error: 'Failed to save push subscription' });
    }
};

export const updatePushPreferences = async (req: Request, res: Response) => {
    const { endpoint, followedClubs, notifyHolidays, notifyClubs } = req.body ?? {};
    if (!isValidPushEndpoint(endpoint)) {
        res.status(400).json({ error: 'Invalid push subscription endpoint' });
        return;
    }

    try {
        await prisma.pushSubscription.update({
            where: { endpoint },
            data: {
                ...(followedClubs !== undefined ? { followedClubs: normalizeFollowedClubs(followedClubs) } : {}),
                ...(typeof notifyHolidays === 'boolean' ? { notifyHolidays } : {}),
                ...(typeof notifyClubs === 'boolean' ? { notifyClubs } : {}),
            },
        });
        res.json({ ok: true });
    } catch (err) {
        const code = (err as { code?: string })?.code;
        if (code === 'P2025') {
            res.status(404).json({ error: 'Push subscription not found' });
            return;
        }
        if (isMissingTableError(err)) {
            res.status(503).json({ error: 'Push notifications database table has not been initialized yet' });
            return;
        }
        console.error('Error updating push preferences:', err);
        res.status(500).json({ error: 'Failed to update push preferences' });
    }
};

export const unsubscribePush = async (req: Request, res: Response) => {
    const { endpoint } = req.body ?? {};
    if (!isValidPushEndpoint(endpoint)) {
        res.status(400).json({ error: 'Invalid push subscription endpoint' });
        return;
    }

    try {
        await prisma.pushSubscription.deleteMany({ where: { endpoint } });
        res.json({ ok: true });
    } catch (err) {
        if (isMissingTableError(err)) {
            res.json({ ok: true });
            return;
        }
        console.error('Error unsubscribing push:', err);
        res.status(500).json({ error: 'Failed to unsubscribe push notifications' });
    }
};

export const sendTestPush = async (req: Request, res: Response) => {
    const cfg = getVapidConfig();
    if (!cfg) {
        res.status(400).json({ error: 'VAPID keys are not configured on the server' });
        return;
    }
    const title = typeof req.body?.title === 'string' && req.body.title.trim()
        ? req.body.title.trim().slice(0, 120)
        : 'Wildcat Clubs Reminder';
    const body = typeof req.body?.body === 'string' && req.body.body.trim()
        ? req.body.body.trim().slice(0, 240)
        : 'Push notifications are active for your BCSS calendar.';

    try {
        const subs = await prisma.pushSubscription.findMany({
            select: { id: true, endpoint: true, p256dh: true, auth: true },
        });
        const result = await sendPushNotificationsToTargets(subs, { title, body, url: '/' });
        res.json({ ok: true, ...result });
    } catch (err) {
        if (isMissingTableError(err)) {
            res.status(503).json({ error: 'Push notifications database table has not been initialized yet' });
            return;
        }
        console.error('Error sending test push:', err);
        res.status(500).json({ error: 'Failed to send test push' });
    }
};
