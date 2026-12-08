import webpush from 'web-push';
import { prisma } from '../prismaClient';

export interface VapidConfig {
    publicKey: string;
    privateKey: string;
    subject: string;
}

export const getVapidConfig = (): VapidConfig | null => {
    const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
    const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
    const subject = process.env.VAPID_SUBJECT?.trim() || 'mailto:admin@bcsscalendar.local';
    if (!publicKey || !privateKey) return null;
    return { publicKey, privateKey, subject };
};

interface EventPushParams {
    title: string;
    date: Date;
    clubId: string | null;
    tags: string[];
    eventId?: string;
}

const ANNOUNCEMENT_TAGS = new Set(['no school', 'observed day', 'holiday']);

export const sendPushNotificationsToTargets = async (
    targets: Array<{ id: string; endpoint: string; p256dh: string; auth: string }>,
    payload: { title: string; body: string; url: string }
): Promise<{ sent: number; removed: number }> => {
    const cfg = getVapidConfig();
    if (!cfg || targets.length === 0) return { sent: 0, removed: 0 };

    webpush.setVapidDetails(cfg.subject, cfg.publicKey, cfg.privateKey);
    const serialized = JSON.stringify(payload);
    let sent = 0;
    const staleIds: string[] = [];

    await Promise.all(
        targets.map(async (sub) => {
            try {
                await webpush.sendNotification(
                    { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
                    serialized
                );
                sent += 1;
            } catch (err: unknown) {
                const statusCode = (err as { statusCode?: number })?.statusCode;
                if (statusCode === 404 || statusCode === 410) {
                    staleIds.push(sub.id);
                }
            }
        })
    );

    if (staleIds.length > 0) {
        await prisma.pushSubscription.deleteMany({ where: { id: { in: staleIds } } }).catch(() => {});
    }

    return { sent, removed: staleIds.length };
};

export const dispatchEventPushNotifications = async (params: EventPushParams): Promise<void> => {
    const cfg = getVapidConfig();
    if (!cfg) return;

    const isAnnouncement = params.tags.some((t) => ANNOUNCEMENT_TAGS.has(t.trim().toLowerCase()));
    if (!isAnnouncement && !params.clubId) return;

    try {
        let clubName: string | null = null;
        if (params.clubId) {
            const club = await prisma.club.findUnique({
                where: { id: params.clubId },
                select: { name: true },
            });
            clubName = club?.name || null;
        }

        const orFilters = [];
        if (isAnnouncement) {
            orFilters.push({ notifyHolidays: true });
        }
        if (params.clubId) {
            orFilters.push({
                notifyClubs: true,
                followedClubs: { has: params.clubId },
            });
        }
        if (orFilters.length === 0) return;

        const subs = await prisma.pushSubscription.findMany({
            where: { OR: orFilters },
            select: { id: true, endpoint: true, p256dh: true, auth: true },
        });
        if (subs.length === 0) return;

        const targetEvent = params.eventId
            ? params.eventId
            : (await prisma.event.findFirst({
                  where: { title: params.title, date: params.date, clubId: params.clubId },
                  select: { id: true },
                  orderBy: { createdAt: 'desc' },
              }))?.id;

        const titlePrefix = isAnnouncement
            ? 'BCSS Schedule Alert'
            : clubName
                ? `${clubName} Update`
                : 'BCSS Calendar Event';

        const url = targetEvent ? `/events/${targetEvent}` : '/calendar';

        await sendPushNotificationsToTargets(subs, {
            title: titlePrefix,
            body: params.title,
            url,
        });
    } catch (err) {
        // Never fail event creation if push table hasn't been synced or push delivery errors
        console.warn('Push dispatch skipped/failed:', err);
    }
};
