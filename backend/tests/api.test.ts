import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';

const mockPrisma = vi.hoisted(() => {
    process.env.JWT_SECRET = 'test-secret-key';
    const client = {
        event: {
            findMany: vi.fn(),
            findUnique: vi.fn(),
            findFirst: vi.fn(),
            count: vi.fn(),
            createMany: vi.fn(),
            update: vi.fn(),
            delete: vi.fn(),
            deleteMany: vi.fn(),
        },
        club: {
            findMany: vi.fn(),
            findUnique: vi.fn(),
            count: vi.fn(),
            create: vi.fn(),
            update: vi.fn(),
            delete: vi.fn(),
            deleteMany: vi.fn(),
        },
        category: {
            findMany: vi.fn(),
            upsert: vi.fn(),
            update: vi.fn(),
            delete: vi.fn(),
        },
        metrics: {
            findFirst: vi.fn(),
            update: vi.fn(),
            upsert: vi.fn(),
        },
        pushSubscription: {
            upsert: vi.fn(),
            update: vi.fn(),
            deleteMany: vi.fn(),
            findMany: vi.fn(),
        },
        $transaction: vi.fn(async (ops: unknown) => {
            if (typeof ops === 'function') {
                return ops(client);
            }
            return Promise.all(ops as Promise<unknown>[]);
        }),
    };
    return client;
});

const mockWebPush = vi.hoisted(() => ({
    setVapidDetails: vi.fn(),
    sendNotification: vi.fn(),
}));

vi.mock('web-push', () => ({
    default: mockWebPush,
    ...mockWebPush,
}));

vi.mock('../src/prismaClient', () => ({ prisma: mockPrisma }));

import { createApp } from '../src/app';
import { clearCache } from '../src/utils/cache';
import { jwtSecret } from '../src/config';

const app = createApp();
const adminToken = jwt.sign({ userId: 'u1', username: 'admin' }, jwtSecret, { algorithm: 'HS256', expiresIn: '1h' });
const authCookie = `token=${adminToken}`;

describe('BCSS Calendar API', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        clearCache();
    });

    it('rejects events where endDate is earlier than date or title exceeds max length', async () => {
        const resBadEnd = await request(app)
            .post('/api/events')
            .set('Cookie', authCookie)
            .send({
                title: 'Late Test',
                date: '2026-12-10T22:00:00.000Z',
                endDate: '2026-12-10T21:00:00.000Z',
            });
        expect(resBadEnd.status).toBe(400);

        const resLongTitle = await request(app)
            .post('/api/events')
            .set('Cookie', authCookie)
            .send({
                title: 'A'.repeat(201),
                date: '2026-12-10T22:00:00.000Z',
            });
        expect(resLongTitle.status).toBe(400);

        const resBoolDate = await request(app)
            .post('/api/events')
            .set('Cookie', authCookie)
            .send({
                title: 'Bool Date',
                date: true,
            });
        expect(resBoolDate.status).toBe(400);

        const resBoolEndDate = await request(app)
            .post('/api/events')
            .set('Cookie', authCookie)
            .send({
                title: 'Bool EndDate',
                date: '2026-12-10T22:00:00.000Z',
                endDate: true,
            });
        expect(resBoolEndDate.status).toBe(400);

        const resBadRecurrenceEnd = await request(app)
            .post('/api/events')
            .set('Cookie', authCookie)
            .send({
                title: 'Bad Recurrence End',
                date: '2026-12-10T22:00:00.000Z',
                recurring: 'weekly',
                recurrenceEndDate: 'not-a-date',
            });
        expect(resBadRecurrenceEnd.status).toBe(400);

        const resEarlyRecurrenceEnd = await request(app)
            .post('/api/events')
            .set('Cookie', authCookie)
            .send({
                title: 'Early Recurrence End',
                date: '2026-12-10T22:00:00.000Z',
                recurring: 'weekly',
                recurrenceEndDate: '2026-12-09',
            });
        expect(resEarlyRecurrenceEnd.status).toBe(400);
    });

    it('generates seriesId for recurring events and exports RFC-5545 folded/escaped ICS', async () => {
        mockPrisma.event.createMany.mockResolvedValue({ count: 2 });
        const createRes = await request(app)
            .post('/api/events')
            .set('Cookie', authCookie)
            .send({
                title: 'Weekly Club',
                date: '2026-12-10T22:00:00.000Z',
                endDate: '2026-12-10T23:00:00.000Z',
                recurring: 'weekly',
                recurrenceEndDate: '2026-12-17',
            });
        expect(createRes.status).toBe(201);
        expect(typeof createRes.body.seriesId).toBe('string');

        const ev = {
            id: 'ev-ics-1',
            title: 'Holiday, Showcase; Special \\ Edition ' + '🎉'.repeat(25),
            date: new Date('2026-12-10T22:00:00.000Z'),
            endDate: new Date('2026-12-10T23:00:00.000Z'),
            description: 'Line 1\nLine 2, with; backslash\\',
            clubId: null,
            club: null,
            recurring: 'weekly',
            seriesId: createRes.body.seriesId,
            tags: [],
        };
        mockPrisma.event.findUnique.mockResolvedValue(ev);
        mockPrisma.event.findFirst.mockResolvedValue({
            ...ev,
            date: new Date('2026-12-17T22:00:00.000Z'),
            endDate: new Date('2026-12-17T23:00:00.000Z'),
        });

        const icsRes = await request(app).get('/api/events/ev-ics-1/ics');
        expect(icsRes.status).toBe(200);
        const lines = icsRes.text.split('\r\n');
        for (const line of lines) {
            expect(Buffer.byteLength(line, 'utf8')).toBeLessThanOrEqual(75);
        }
        expect(icsRes.text).toContain('UNTIL=20261217T220000Z');
        expect(icsRes.text).toContain('Line 1\\nLine 2\\, with\\; backslash\\\\');
    });

    it('supports server-side pagination and archived event metadata', async () => {
        mockPrisma.event.findMany.mockResolvedValue([
            { id: 'e1', title: 'Old Event', date: new Date('2025-05-01T20:00:00.000Z'), endDate: null, tags: [], club: null },
        ]);
        mockPrisma.event.count.mockResolvedValue(3);

        const pageRes = await request(app).get('/api/events?range=archived&page=1&limit=1');
        expect(pageRes.status).toBe(200);
        expect(pageRes.body).toMatchObject({
            total: 3,
            page: 1,
            limit: 1,
            totalPages: 3,
            hasMore: true,
        });

        mockPrisma.club.findMany.mockResolvedValue([]);
        mockPrisma.category.findMany.mockResolvedValue([]);
        mockPrisma.metrics.findFirst.mockResolvedValue({ activeUsers: 1700 });
        mockPrisma.club.count.mockResolvedValue(53);
        mockPrisma.event.count.mockResolvedValue(42);

        const bootRes = await request(app).get('/api/bootstrap');
        expect(bootRes.status).toBe(200);
        expect(bootRes.body.metrics.archivedEventCount).toBe(42);
        expect(typeof bootRes.body.archiveCutoff).toBe('string');
    });

    it('validates category colors, normalizes club social links, and cleans up tags in deleteCategory transaction', async () => {
        const badColor = await request(app)
            .put('/api/categories/STEM/color')
            .set('Cookie', authCookie)
            .send({ color: 'red; background:url(x)' });
        expect(badColor.status).toBe(400);

        const goodColor = await (async () => {
            mockPrisma.category.update.mockResolvedValue({ name: 'STEM', color: '#2563EB' });
            return request(app)
                .put('/api/categories/STEM/color')
                .set('Cookie', authCookie)
                .send({ color: '#2563EB' });
        })();
        expect(goodColor.status).toBe(200);

        mockPrisma.category.upsert.mockResolvedValue({ name: 'Arts', color: 'var(--bcss-red)' });
        mockPrisma.club.create.mockImplementation(async ({ data }) => ({ id: 'c-new', ...data }));
        const clubRes = await request(app)
            .post('/api/clubs')
            .set('Cookie', authCookie)
            .send({
                name: 'Crochet Club',
                category: 'Arts',
                description: 'Yarn crafts',
                instagram: 'bcss_crochet.club (instagram)',
                discord: 'abc123',
            });
        expect(clubRes.status).toBe(201);
        expect(clubRes.body.instagram).toBe('https://instagram.com/bcss_crochet.club');
        expect(clubRes.body.discord).toBe('https://discord.gg/abc123');

        mockPrisma.club.findMany.mockResolvedValue([]);
        mockPrisma.event.findMany.mockResolvedValue([{ id: 'school-ev', tags: ['STEM', 'Observed Day'] }]);
        mockPrisma.event.update.mockResolvedValue({});
        mockPrisma.club.deleteMany.mockResolvedValue({ count: 0 });
        mockPrisma.category.delete.mockResolvedValue({ name: 'STEM' });

        const delCat = await request(app)
            .delete('/api/categories/STEM')
            .set('Cookie', authCookie);
        expect(delCat.status).toBe(200);
        expect(mockPrisma.event.update).toHaveBeenCalledWith({
            where: { id: 'school-ev' },
            data: { tags: ['Observed Day'] },
        });
    });

    it('rejects non-string auth payloads with 400 and supports instagr.am/discord invite normalization and transactional club delete', async () => {
        const badLogin = await request(app)
            .post('/api/auth/login')
            .send({ username: { ne: '' }, password: 'secret' });
        expect(badLogin.status).toBe(400);

        mockPrisma.category.upsert.mockResolvedValue({ name: 'STEM', color: 'var(--bcss-red)' });
        mockPrisma.club.create.mockImplementation(async ({ data }) => ({ id: 'c-2', ...data }));
        const clubRes = await request(app)
            .post('/api/clubs')
            .set('Cookie', authCookie)
            .send({
                name: 'Math Club',
                category: 'STEM',
                description: 'Numbers',
                instagram: 'instagr.am/bcss_math',
                discord: 'invite/xyz999',
            });
        expect(clubRes.status).toBe(201);
        expect(clubRes.body.instagram).toBe('https://instagr.am/bcss_math');
        expect(clubRes.body.discord).toBe('https://discord.gg/xyz999');

        mockPrisma.event.deleteMany.mockResolvedValue({ count: 2 });
        mockPrisma.club.delete.mockResolvedValue({ id: 'c-2' });
        const delClub = await request(app)
            .delete('/api/clubs/c-2')
            .set('Cookie', authCookie);
        expect(delClub.status).toBe(200);
        expect(mockPrisma.$transaction).toHaveBeenCalled();
    });

    it('handles pagination bounds, recurring event updates/decoupling, and today all-day event counting', async () => {
        mockPrisma.event.findMany.mockResolvedValue([]);
        mockPrisma.event.count.mockResolvedValue(0);
        const emptyPage = await request(app).get('/api/events?page=-3&limit=999');
        expect(emptyPage.status).toBe(200);
        expect(emptyPage.body).toEqual({
            events: [],
            total: 0,
            page: 1,
            limit: 200,
            totalPages: 1,
            hasMore: false,
        });

        const hugePage = await request(app).get('/api/events?page=999999999&limit=200');
        expect(hugePage.status).toBe(200);
        expect(hugePage.body.page).toBe(100000);
        expect(mockPrisma.event.findMany).toHaveBeenLastCalledWith(
            expect.objectContaining({
                skip: 99999 * 200,
                take: 200,
            })
        );

        // Today's all-day event (school midnight) should count as upcoming all day
        const now = new Date();
        const schoolMidnightToday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 7, 0, 0));
        // Ensure it falls on today or tomorrow in UTC-7 regardless of test runner clock
        const futureOrToday = schoolMidnightToday.getTime() + 24 * 60 * 60 * 1000 > now.getTime()
            ? schoolMidnightToday
            : new Date(schoolMidnightToday.getTime() + 24 * 60 * 60 * 1000);
        const multiDayStart = new Date(futureOrToday.getTime() - 2 * 24 * 60 * 60 * 1000);
        mockPrisma.event.findMany.mockResolvedValue([
            { id: 'allday-1', title: 'Pro-D Day', date: futureOrToday, endDate: null, recurring: null, seriesId: null, clubId: null, tags: ['No School'], club: null },
            { id: 'allday-multi', title: 'Spirit Days', date: multiDayStart, endDate: futureOrToday, recurring: null, seriesId: null, clubId: null, tags: ['Observed Day'], club: null },
        ]);
        mockPrisma.club.findMany.mockResolvedValue([]);
        mockPrisma.category.findMany.mockResolvedValue([]);
        mockPrisma.metrics.findFirst.mockResolvedValue({ activeUsers: 10 });
        mockPrisma.club.count.mockResolvedValue(1);
        mockPrisma.event.count.mockResolvedValue(0);

        const bootRes = await request(app).get('/api/bootstrap');
        expect(bootRes.status).toBe(200);
        expect(bootRes.body.metrics.eventCount).toBe(2);

        // Decoupling a single occurrence of a recurring series clears recurring & seriesId
        mockPrisma.event.findUnique.mockResolvedValue({
            id: 'occ-1',
            title: 'Weekly Chess',
            date: new Date('2026-12-10T22:00:00.000Z'),
            endDate: null,
            description: null,
            clubId: null,
            recurring: 'weekly',
            seriesId: 'series-1',
            tags: [],
        });
        mockPrisma.event.update.mockResolvedValue({ id: 'occ-1' });

        const decoupleRes = await request(app)
            .put('/api/events/occ-1?allFuture=false')
            .set('Cookie', authCookie)
            .send({
                title: 'Weekly Chess (Special Room)',
                date: '2026-12-10T22:00:00.000Z',
                recurring: 'weekly',
            });
        expect(decoupleRes.status).toBe(200);
        expect(mockPrisma.event.update).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { id: 'occ-1' },
                data: expect.objectContaining({
                    recurring: null,
                    seriesId: null,
                }),
            })
        );
    });

    it('exposes optional push config and validates push subscriptions', async () => {
        const keyRes = await request(app).get('/api/push/vapid-public-key');
        expect(keyRes.status).toBe(200);
        expect(keyRes.body).toEqual({ enabled: false, publicKey: null });

        const badSub = await request(app)
            .post('/api/push/subscribe')
            .send({ endpoint: 'http://evil.example/push', keys: { p256dh: 'a', auth: 'b' } });
        expect(badSub.status).toBe(400);

        const blankKeySub = await request(app)
            .post('/api/push/subscribe')
            .send({ endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: '   ', auth: 'b' } });
        expect(blankKeySub.status).toBe(400);

        mockPrisma.pushSubscription.upsert.mockResolvedValue({ id: 'sub-1' });
        const goodSub = await request(app)
            .post('/api/push/subscribe')
            .send({
                endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
                keys: { p256dh: 'key1', auth: 'auth1' },
                followedClubs: ['c1'],
                notifyHolidays: true,
                notifyClubs: true,
            });
        expect(goodSub.status).toBe(201);

        // Omitting followedClubs on re-subscribe must not overwrite existing followedClubs in update
        await request(app)
            .post('/api/push/subscribe')
            .send({
                endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
                keys: { p256dh: 'key1', auth: 'auth1' },
            });
        const secondUpsertArg = mockPrisma.pushSubscription.upsert.mock.calls[1]?.[0];
        expect(secondUpsertArg?.update).not.toHaveProperty('followedClubs');
    });

    it('includes today school-midnight all-day events in GET /api/events?range=upcoming and GET /api/dashboard queries', async () => {
        mockPrisma.event.findMany.mockResolvedValue([]);
        mockPrisma.metrics.findFirst.mockResolvedValue({ activeUsers: 1 });
        mockPrisma.club.count.mockResolvedValue(0);
        mockPrisma.club.findMany.mockResolvedValue([]);
        mockPrisma.category.findMany.mockResolvedValue([]);

        const upcomingRes = await request(app).get('/api/events?range=upcoming');
        expect(upcomingRes.status).toBe(200);
        const upcomingWhere = mockPrisma.event.findMany.mock.calls[0]?.[0]?.where;
        expect(upcomingWhere).toBeDefined();
        expect(upcomingWhere.OR).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ endDate: null, date: expect.any(Date) }),
                expect.objectContaining({ endDate: null, date: { gte: expect.any(Date) } }),
                expect.objectContaining({ endDate: { gte: expect.any(Date) } }),
            ])
        );

        vi.clearAllMocks();
        clearCache();
        mockPrisma.event.findMany.mockResolvedValue([]);
        mockPrisma.metrics.findFirst.mockResolvedValue({ activeUsers: 1 });
        mockPrisma.club.count.mockResolvedValue(0);
        mockPrisma.club.findMany.mockResolvedValue([]);
        mockPrisma.category.findMany.mockResolvedValue([]);

        const dashRes = await request(app).get('/api/dashboard');
        expect(dashRes.status).toBe(200);
        const dashWhere = mockPrisma.event.findMany.mock.calls[1]?.[0]?.where;
        expect(dashWhere?.OR).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ endDate: null, date: expect.any(Date) }),
            ])
        );
    });

    it('exports all-day recurring events with VALUE=DATE and DATE UNTIL in ICS', async () => {
        const allDayEv = {
            id: 'ev-allday-1',
            title: 'Spirit Week',
            date: new Date('2026-12-10T07:00:00.000Z'), // Dec 10 00:00 UTC-7
            endDate: new Date('2026-12-11T06:59:59.000Z'), // Dec 10 23:59:59 UTC-7
            description: 'Show school spirit!',
            clubId: null,
            club: null,
            recurring: 'weekly',
            seriesId: 'series-allday',
            tags: ['Observed Day'],
        };
        mockPrisma.event.findUnique.mockResolvedValue(allDayEv);
        mockPrisma.event.findFirst.mockResolvedValue({
            ...allDayEv,
            date: new Date('2026-12-17T07:00:00.000Z'),
            endDate: new Date('2026-12-18T06:59:59.000Z'),
        });

        const icsRes = await request(app).get('/api/events/ev-allday-1/ics');
        expect(icsRes.status).toBe(200);
        expect(icsRes.text).toContain('DTSTART;VALUE=DATE:20261210');
        expect(icsRes.text).toContain('DTEND;VALUE=DATE:20261211');
        expect(icsRes.text).toContain('RRULE:FREQ=WEEKLY;UNTIL=20261217');
    });

    it('spawns recurring occurrences when converting a one-off event into a recurring series', async () => {
        mockPrisma.event.findUnique.mockResolvedValue({
            id: 'oneoff-1',
            title: 'Coding Workshop',
            date: new Date('2026-12-10T22:00:00.000Z'),
            endDate: new Date('2026-12-10T23:00:00.000Z'),
            description: null,
            clubId: null,
            recurring: null,
            seriesId: null,
            tags: [],
        });
        mockPrisma.event.update.mockResolvedValue({ id: 'oneoff-1' });
        mockPrisma.event.createMany.mockResolvedValue({ count: 2 });

        const res = await request(app)
            .put('/api/events/oneoff-1')
            .set('Cookie', authCookie)
            .send({
                title: 'Coding Workshop',
                date: '2026-12-10T22:00:00.000Z',
                endDate: '2026-12-10T23:00:00.000Z',
                recurring: 'weekly',
                recurrenceEndDate: '2026-12-24',
            });
        expect(res.status).toBe(200);
        expect(mockPrisma.event.update).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { id: 'oneoff-1' },
                data: expect.objectContaining({
                    recurring: 'weekly',
                    seriesId: expect.any(String),
                }),
            })
        );
        expect(mockPrisma.event.createMany).toHaveBeenCalledWith({
            data: expect.arrayContaining([
                expect.objectContaining({ title: 'Coding Workshop', recurring: 'weekly' }),
            ]),
        });
        expect(mockPrisma.event.createMany.mock.calls[0]?.[0]?.data).toHaveLength(2);
    });

    it('preserves multi-day endDate duration across recurring occurrences when recurrenceEndDate is omitted', async () => {
        mockPrisma.event.createMany.mockResolvedValue({ count: 2 });

        const res = await request(app)
            .post('/api/events')
            .set('Cookie', authCookie)
            .send({
                title: 'Weekend Hackathon',
                date: '2027-05-01T15:00:00.000Z',
                endDate: '2027-05-03T00:00:00.000Z', // 33 hours (multi-day)
                recurring: 'monthly',
            });
        expect(res.status).toBe(201);
        const created = mockPrisma.event.createMany.mock.calls[0]?.[0]?.data as Array<{ date: Date; endDate: Date | null }>;
        expect(created.length).toBeGreaterThanOrEqual(2);
        for (const ev of created) {
            expect(ev.endDate).toBeInstanceOf(Date);
            expect(ev.endDate!.getTime() - ev.date.getTime()).toBe(33 * 60 * 60 * 1000);
        }
    });

    it('supports push preferences updates, unsubscribes, test push, stale cleanup, and event push dispatch', async () => {
        const badPref = await request(app)
            .put('/api/push/preferences')
            .send({ endpoint: 'ftp://bad.example/push' });
        expect(badPref.status).toBe(400);

        mockPrisma.pushSubscription.update.mockRejectedValueOnce({ code: 'P2025' });
        const missingPref = await request(app)
            .put('/api/push/preferences')
            .send({ endpoint: 'https://fcm.googleapis.com/fcm/send/missing', notifyHolidays: false });
        expect(missingPref.status).toBe(404);

        mockPrisma.pushSubscription.update.mockRejectedValueOnce({ code: 'P2021' });
        const noTablePref = await request(app)
            .put('/api/push/preferences')
            .send({ endpoint: 'https://fcm.googleapis.com/fcm/send/abc', notifyClubs: false });
        expect(noTablePref.status).toBe(503);

        mockPrisma.pushSubscription.update.mockResolvedValueOnce({ id: 'sub-1' });
        const okPref = await request(app)
            .put('/api/push/preferences')
            .send({ endpoint: 'https://fcm.googleapis.com/fcm/send/abc', followedClubs: ['c1', 'c1', '  '], notifyHolidays: false });
        expect(okPref.status).toBe(200);
        expect(mockPrisma.pushSubscription.update).toHaveBeenLastCalledWith({
            where: { endpoint: 'https://fcm.googleapis.com/fcm/send/abc' },
            data: { followedClubs: ['c1'], notifyHolidays: false },
        });

        mockPrisma.pushSubscription.deleteMany.mockResolvedValue({ count: 1 });
        const unsubRes = await request(app)
            .post('/api/push/unsubscribe')
            .send({ endpoint: 'https://fcm.googleapis.com/fcm/send/abc' });
        expect(unsubRes.status).toBe(200);

        const unauthTest = await request(app).post('/api/push/test').send({});
        expect(unauthTest.status).toBe(401);

        const unconfiguredTest = await request(app)
            .post('/api/push/test')
            .set('Cookie', authCookie)
            .send({});
        expect(unconfiguredTest.status).toBe(400);

        process.env.VAPID_PUBLIC_KEY = 'test-pub-key';
        process.env.VAPID_PRIVATE_KEY = 'test-priv-key';
        process.env.VAPID_SUBJECT = 'mailto:admin@bcss.test';
        try {
            mockPrisma.pushSubscription.findMany.mockResolvedValueOnce([
                { id: 's-ok', endpoint: 'https://fcm.googleapis.com/fcm/send/ok', p256dh: 'p1', auth: 'a1' },
                { id: 's-gone', endpoint: 'https://fcm.googleapis.com/fcm/send/gone', p256dh: 'p2', auth: 'a2' },
            ]);
            mockWebPush.sendNotification
                .mockResolvedValueOnce({ statusCode: 201 })
                .mockRejectedValueOnce({ statusCode: 410 });
            mockPrisma.pushSubscription.deleteMany.mockResolvedValueOnce({ count: 1 });

            const sentTest = await request(app)
                .post('/api/push/test')
                .set('Cookie', authCookie)
                .send({ title: 'Test Alert', body: 'Hello Wildcats' });
            expect(sentTest.status).toBe(200);
            expect(sentTest.body).toEqual({ ok: true, sent: 1, removed: 1 });
            expect(mockPrisma.pushSubscription.deleteMany).toHaveBeenCalledWith({
                where: { id: { in: ['s-gone'] } },
            });

            // Creating a club event dispatches push notifications to matching subscribers
            mockPrisma.club.findUnique
                .mockResolvedValueOnce({ id: 'c1' })
                .mockResolvedValueOnce({ name: 'Robotics Club' });
            mockPrisma.event.createMany.mockResolvedValueOnce({ count: 1 });
            mockPrisma.pushSubscription.findMany.mockResolvedValueOnce([
                { id: 's-ok', endpoint: 'https://fcm.googleapis.com/fcm/send/ok', p256dh: 'p1', auth: 'a1' },
            ]);
            mockPrisma.event.findFirst.mockResolvedValueOnce({ id: 'ev-new-1' });
            mockWebPush.sendNotification.mockResolvedValueOnce({ statusCode: 201 });

            const evRes = await request(app)
                .post('/api/events')
                .set('Cookie', authCookie)
                .send({
                    title: 'Build Session',
                    date: '2026-12-15T22:00:00.000Z',
                    clubId: 'c1',
                });
            expect(evRes.status).toBe(201);
            // Allow background void dispatch promise to settle
            await new Promise((r) => setTimeout(r, 20));
            expect(mockWebPush.sendNotification).toHaveBeenLastCalledWith(
                { endpoint: 'https://fcm.googleapis.com/fcm/send/ok', keys: { p256dh: 'p1', auth: 'a1' } },
                JSON.stringify({
                    title: 'Robotics Club Update',
                    body: 'Build Session',
                    url: '/events/ev-new-1',
                })
            );
        } finally {
            delete process.env.VAPID_PUBLIC_KEY;
            delete process.env.VAPID_PRIVATE_KEY;
            delete process.env.VAPID_SUBJECT;
        }
    });

    it('handles allFuture recurring series cadence changes, cutoff pruning/extension, and series deletion', async () => {
        const seriesBase = {
            id: 'occ-1',
            title: 'Weekly Club',
            date: new Date('2026-12-10T22:00:00.000Z'),
            endDate: new Date('2026-12-10T23:00:00.000Z'),
            description: null,
            clubId: null,
            recurring: 'weekly',
            seriesId: 'series-edit',
            tags: [],
        };
        const occ2 = { ...seriesBase, id: 'occ-2', date: new Date('2026-12-17T22:00:00.000Z'), endDate: new Date('2026-12-17T23:00:00.000Z') };
        const occ3 = { ...seriesBase, id: 'occ-3', date: new Date('2026-12-24T22:00:00.000Z'), endDate: new Date('2026-12-24T23:00:00.000Z') };

        // 1. Shortening recurrenceEndDate prunes future occurrences past the cutoff
        mockPrisma.event.findUnique.mockResolvedValueOnce(seriesBase);
        mockPrisma.event.findFirst.mockResolvedValueOnce(null);
        mockPrisma.event.findMany.mockResolvedValueOnce([seriesBase, occ2, occ3]);
        mockPrisma.event.update.mockResolvedValue({});
        mockPrisma.event.deleteMany.mockResolvedValue({ count: 1 });

        const pruneRes = await request(app)
            .put('/api/events/occ-1?allFuture=true')
            .set('Cookie', authCookie)
            .send({
                title: 'Weekly Club',
                date: '2026-12-10T22:00:00.000Z',
                endDate: '2026-12-10T23:00:00.000Z',
                recurring: 'weekly',
                recurrenceEndDate: '2026-12-17',
            });
        expect(pruneRes.status).toBe(200);
        expect(mockPrisma.event.deleteMany).toHaveBeenCalledWith({
            where: { id: { in: ['occ-3'] } },
        });

        // 2. Changing cadence from weekly -> monthly deletes old future occurrences and spawns monthly ones
        mockPrisma.event.findUnique.mockResolvedValueOnce(seriesBase);
        mockPrisma.event.findFirst.mockResolvedValueOnce(null);
        mockPrisma.event.findMany.mockResolvedValueOnce([seriesBase, occ2, occ3]);
        mockPrisma.event.createMany.mockResolvedValue({ count: 2 });

        const cadenceRes = await request(app)
            .put('/api/events/occ-1?allFuture=true')
            .set('Cookie', authCookie)
            .send({
                title: 'Monthly Club',
                date: '2026-12-10T22:00:00.000Z',
                endDate: '2026-12-10T23:00:00.000Z',
                recurring: 'monthly',
                recurrenceEndDate: '2027-02-10',
            });
        expect(cadenceRes.status).toBe(200);
        expect(mockPrisma.event.deleteMany).toHaveBeenLastCalledWith({
            where: { id: { in: ['occ-2', 'occ-3'] } },
        });
        const spawnedMonthly = mockPrisma.event.createMany.mock.calls.at(-1)?.[0]?.data as Array<{ recurring: string }>;
        expect(spawnedMonthly).toHaveLength(2);
        expect(spawnedMonthly.every((e) => e.recurring === 'monthly')).toBe(true);

        // 3. Mid-series allFuture=true split mints a new seriesId when earlier occurrences exist
        mockPrisma.event.findUnique.mockResolvedValueOnce(occ2);
        mockPrisma.event.findFirst.mockResolvedValueOnce({ id: 'occ-1' });
        mockPrisma.event.findMany.mockResolvedValueOnce([occ2, occ3]);
        mockPrisma.event.update.mockClear();

        const splitRes = await request(app)
            .put('/api/events/occ-2?allFuture=true')
            .set('Cookie', authCookie)
            .send({
                title: 'Split Series',
                date: '2026-12-17T22:00:00.000Z',
                endDate: '2026-12-17T23:00:00.000Z',
                recurring: 'weekly',
            });
        expect(splitRes.status).toBe(200);
        const updatedSeriesId = mockPrisma.event.update.mock.calls[0]?.[0]?.data?.seriesId;
        expect(typeof updatedSeriesId).toBe('string');
        expect(updatedSeriesId).not.toBe('series-edit');

        // 4. Deleting allFuture deletes series >= event.date
        mockPrisma.event.findUnique.mockResolvedValueOnce(seriesBase);
        const delSeriesRes = await request(app)
            .delete('/api/events/occ-1?allFuture=true')
            .set('Cookie', authCookie);
        expect(delSeriesRes.status).toBe(200);
        expect(mockPrisma.event.deleteMany).toHaveBeenLastCalledWith({
            where: {
                seriesId: 'series-edit',
                date: { gte: seriesBase.date },
            },
        });
    });

    it('rejects reserved marker categories on clubs, aligns social normalization, and atomically upserts first Metrics row', async () => {
        const reservedClub = await request(app)
            .post('/api/clubs')
            .set('Cookie', authCookie)
            .send({
                name: 'Holiday Club',
                category: 'No School',
                description: 'Invalid category test',
            });
        expect(reservedClub.status).toBe(400);

        const longHandleClub = await request(app)
            .post('/api/clubs')
            .set('Cookie', authCookie)
            .send({
                name: 'Long Handle Club',
                category: 'Arts',
                description: 'Handle length check',
                instagram: '@' + 'a'.repeat(31),
            });
        expect(longHandleClub.status).toBe(400);

        mockPrisma.category.upsert.mockResolvedValue({ name: 'Arts', color: 'var(--bcss-red)' });
        mockPrisma.club.create.mockImplementation(async ({ data }) => ({ id: 'c-social', ...data }));
        const schemeLessClub = await request(app)
            .post('/api/clubs')
            .set('Cookie', authCookie)
            .send({
                name: 'Web Club',
                category: 'Arts',
                description: 'Scheme-less URL parity',
                instagram: 'www.example.com/club',
            });
        expect(schemeLessClub.status).toBe(201);
        expect(schemeLessClub.body.instagram).toBe('https://www.example.com/club');

        mockPrisma.metrics.findFirst.mockResolvedValueOnce(null);
        mockPrisma.metrics.upsert.mockResolvedValueOnce({ id: 'default-metrics', activeUsers: 1, portalSignups: 0 });
        const visitRes = await request(app).post('/api/metrics/visit');
        expect(visitRes.status).toBe(200);
        expect(mockPrisma.metrics.upsert).toHaveBeenCalledWith({
            where: { id: 'default-metrics' },
            update: { activeUsers: { increment: 1 } },
            create: { id: 'default-metrics', activeUsers: 1, portalSignups: 0 },
        });
    });

    it('isolates legacy seriesId:null lookups, rejects @user.name/path URLs, and blocks cross-site form CSRF', async () => {
        // Legacy recurring event without seriesId uses explicit seriesId: null
        const legacyEv = {
            id: 'legacy-1',
            title: 'Legacy Chess',
            date: new Date('2026-12-10T22:00:00.000Z'),
            endDate: null,
            description: null,
            clubId: null,
            recurring: 'weekly',
            seriesId: null,
            tags: [],
        };
        mockPrisma.event.findUnique.mockResolvedValueOnce(legacyEv);
        mockPrisma.event.findFirst.mockResolvedValueOnce(null);
        await request(app).get('/api/events/legacy-1');
        expect(mockPrisma.event.findFirst).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({
                    title: 'Legacy Chess',
                    seriesId: null,
                }),
            })
        );

        // @user.name/path must not slip past URL validation as userinfo
        const badInstaPath = await request(app)
            .post('/api/clubs')
            .set('Cookie', authCookie)
            .send({
                name: 'Userinfo Test',
                category: 'Arts',
                description: 'Bad link',
                instagram: '@user.name/foo',
            });
        expect(badInstaPath.status).toBe(400);

        // Cross-site HTML form POST to logout / push test is rejected
        const csrfFormRes = await request(app)
            .post('/api/auth/logout')
            .set('Origin', 'https://evil.example')
            .set('Sec-Fetch-Site', 'cross-site')
            .send('foo=bar');
        expect([403, 415]).toContain(csrfFormRes.status);

        const csrfPlainRes = await request(app)
            .post('/api/push/test')
            .set('Cookie', authCookie)
            .set('Content-Type', 'text/plain')
            .send('test');
        expect(csrfPlainRes.status).toBe(415);
    });

    it('filters paginated GET /api/events?range=upcoming consistently with isUpcomingEventAt', async () => {
        const now = new Date();
        const schoolMidnightToday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 7, 0, 0));
        const yesterdayEvening = new Date(schoolMidnightToday.getTime() - 7 * 60 * 60 * 1000);
        const tomorrowNoon = new Date(now.getTime() + 24 * 60 * 60 * 1000);

        mockPrisma.event.findMany.mockResolvedValueOnce([
            // Started yesterday 5 PM school time, ended today 00:00 school time -> NOT upcoming once past 00:00
            { id: 'timed-ended', title: 'Overnight Ended', date: yesterdayEvening, endDate: schoolMidnightToday, tags: [], club: null },
            { id: 'future-ev', title: 'Future Event', date: tomorrowNoon, endDate: null, tags: [], club: null },
        ]);

        // Only run when current time is past schoolMidnightToday; otherwise verify future-ev is included
        const isPastMidnight = now.getTime() > schoolMidnightToday.getTime();
        const res = await request(app).get('/api/events?range=upcoming&page=1&limit=10');
        expect(res.status).toBe(200);
        expect(res.body.events.map((e: { id: string }) => e.id)).toEqual(
            isPastMidnight ? ['future-ev'] : ['timed-ended', 'future-ev']
        );
        expect(res.body.total).toBe(isPastMidnight ? 1 : 2);
    });

    it('sets security headers, disables x-powered-by, blocks SSRF push endpoints, and enforces JSON body limit', async () => {
        const res = await request(app).get('/api/push/vapid-public-key');
        expect(res.status).toBe(200);
        expect(res.headers['x-powered-by']).toBeUndefined();
        expect(res.headers['x-content-type-options']).toBe('nosniff');
        expect(res.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
        expect(res.headers['x-frame-options']).toBe('DENY');

        // Reject private IPs, credentials, non-443 ports, and http://localhost in production
        for (const badEndpoint of [
            'https://127.0.0.1/push',
            'https://169.254.169.254/latest/meta-data/',
            'https://10.0.0.5/push',
            'https://192.168.1.1/push',
            'https://user:pass@fcm.googleapis.com/push',
            'https://fcm.googleapis.com:8443/push',
            'https://internal.local/push',
            'https://[::1]/push',
            'https://[::ffff:127.0.0.1]/push',
            'https://[::ffff:169.254.169.254]/push',
        ]) {
            const badRes = await request(app)
                .post('/api/push/subscribe')
                .send({ endpoint: badEndpoint, keys: { p256dh: 'k', auth: 'a' } });
            expect(badRes.status).toBe(400);
        }

        const prevEnv = process.env.NODE_ENV;
        process.env.NODE_ENV = 'production';
        try {
            const prodHttpLocal = await request(app)
                .post('/api/push/subscribe')
                .send({ endpoint: 'http://localhost:8080/push', keys: { p256dh: 'k', auth: 'a' } });
            expect(prodHttpLocal.status).toBe(400);
        } finally {
            process.env.NODE_ENV = prevEnv;
        }

        // Oversized JSON payload (>100kb) is rejected
        const bigRes = await request(app)
            .post('/api/push/unsubscribe')
            .send({ endpoint: 'https://fcm.googleapis.com/fcm/send/abc', pad: 'x'.repeat(120 * 1024) });
        expect(bigRes.status).toBe(413);
    });
});
