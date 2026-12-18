import { describe, it, expect } from 'vitest';
import { filterRecurringEvents, getRecurringSeriesKey, isSameRecurringSeries } from './recurringUtils';

describe('recurringUtils', () => {
    it('groups recurring series by seriesId even when titles differ', () => {
        const now = Date.now();
        const a = {
            id: '1',
            title: 'Robotics Weekly',
            date: new Date(now + 86_400_000).toISOString(),
            clubId: 'c1',
            recurring: 'weekly',
            seriesId: 'series-123',
        };
        const b = {
            id: '2',
            title: 'Robotics Showcase (Renamed)',
            date: new Date(now + 8 * 86_400_000).toISOString(),
            clubId: 'c1',
            recurring: 'weekly',
            seriesId: 'series-123',
        };

        expect(isSameRecurringSeries(a, b)).toBe(true);
        expect(getRecurringSeriesKey(a)).toBe('series:series-123');

        const filtered = filterRecurringEvents([b, a]);
        expect(filtered.map((e) => e.id)).toEqual(['1']);
    });

    it('falls back to title + clubId + recurring for legacy rows without seriesId and never conflates with seriesId rows', () => {
        const now = Date.now();
        const legacy1 = {
            id: 'l1',
            title: 'Chess',
            date: new Date(now + 86_400_000).toISOString(),
            clubId: 'c1',
            recurring: 'weekly',
            seriesId: null,
        };
        const legacy2 = {
            id: 'l2',
            title: 'Chess',
            date: new Date(now + 8 * 86_400_000).toISOString(),
            clubId: 'c1',
            recurring: 'weekly',
            seriesId: null,
        };
        const modern = {
            id: 'm1',
            title: 'Chess',
            date: new Date(now + 2 * 86_400_000).toISOString(),
            clubId: 'c1',
            recurring: 'weekly',
            seriesId: 'series-chess',
        };

        expect(isSameRecurringSeries(legacy1, legacy2)).toBe(true);
        expect(isSameRecurringSeries(legacy1, modern)).toBe(false);

        const filtered = filterRecurringEvents([legacy1, legacy2, modern]);
        expect(filtered.map((e) => e.id)).toEqual(['l1', 'm1']);
    });

    it('does not hide next week occurrence when a <1h recurring event with explicit endDate has just ended', () => {
        const now = Date.now();
        const justEnded = {
            id: 'short-1',
            title: 'Quick Check-In',
            date: new Date(now - 40 * 60_000).toISOString(),
            endDate: new Date(now - 10 * 60_000).toISOString(),
            clubId: 'c1',
            recurring: 'weekly',
            seriesId: 's-short',
        };
        const nextWeek = {
            id: 'short-2',
            title: 'Quick Check-In',
            date: new Date(now + 7 * 86_400_000).toISOString(),
            endDate: new Date(now + 7 * 86_400_000 + 30 * 60_000).toISOString(),
            clubId: 'c1',
            recurring: 'weekly',
            seriesId: 's-short',
        };

        const filtered = filterRecurringEvents([justEnded, nextWeek]);
        expect(filtered.map((e) => e.id)).toEqual(['short-1', 'short-2']);
    });

    it('treats a multi-day all-day recurring event with midnight endDate as upcoming through end of that school day', () => {
        const now = new Date();
        // Build today's school day midnight in UTC-7 using schoolDayKey via ISO offset
        const schoolNow = new Date(now.getTime() - 7 * 60 * 60 * 1000);
        const y = schoolNow.getUTCFullYear();
        const m = String(schoolNow.getUTCMonth() + 1).padStart(2, '0');
        const d = String(schoolNow.getUTCDate()).padStart(2, '0');
        const todayMidnightUtc = new Date(`${y}-${m}-${d}T07:00:00.000Z`);
        const yesterdayMidnightUtc = new Date(todayMidnightUtc.getTime() - 86_400_000);
        const nextMonthMidnightUtc = new Date(todayMidnightUtc.getTime() + 28 * 86_400_000);

        const ongoingToday = {
            id: 'allday-ongoing',
            title: 'Spirit Days',
            date: yesterdayMidnightUtc.toISOString(),
            endDate: todayMidnightUtc.toISOString(),
            clubId: 'c1',
            recurring: 'monthly',
            seriesId: 's-allday',
        };
        const futureOccurrence = {
            id: 'allday-future',
            title: 'Spirit Days',
            date: nextMonthMidnightUtc.toISOString(),
            clubId: 'c1',
            recurring: 'monthly',
            seriesId: 's-allday',
        };

        const filtered = filterRecurringEvents([ongoingToday, futureOccurrence]);
        expect(filtered.map((e) => e.id)).toEqual(['allday-ongoing']);
    });
});
