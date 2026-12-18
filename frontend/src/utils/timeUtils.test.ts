import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
    fromSchoolTime,
    toSchoolTime,
    schoolDayKey,
    isAllDayEvent,
    formatEventTime,
    isEventLive,
    isEventOnDay,
    detectScheduleMode,
} from './timeUtils';

describe('timeUtils', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('anchors school times to UTC-7 regardless of host timezone', () => {
        const instant = fromSchoolTime('2026-12-10T15:00:00');
        expect(instant.toISOString()).toBe('2026-12-10T22:00:00.000Z');
        expect(schoolDayKey(instant)).toBe('2026-12-10');
        const zoned = toSchoolTime(instant);
        expect(zoned.getHours()).toBe(15);
        expect(zoned.getMinutes()).toBe(0);
    });

    it('does not mark an upcoming event as live seconds before it starts', () => {
        const startIso = '2026-12-10T22:00:00.000Z';

        // 30 seconds before start -> NOT live
        vi.setSystemTime(new Date('2026-12-10T21:59:30.000Z'));
        expect(isEventLive(startIso, null)).toBe(false);

        // Exactly at start -> live
        vi.setSystemTime(new Date('2026-12-10T22:00:00.000Z'));
        expect(isEventLive(startIso, null)).toBe(true);

        // 59m59s after start -> live
        vi.setSystemTime(new Date('2026-12-10T22:59:59.000Z'));
        expect(isEventLive(startIso, null)).toBe(true);

        // 60m after start -> NOT live
        vi.setSystemTime(new Date('2026-12-10T23:00:00.000Z'));
        expect(isEventLive(startIso, null)).toBe(false);
    });

    it('detects all-day events and formats event times accurately', () => {
        const midnightUtc7 = '2026-12-10T07:00:00.000Z';
        expect(isAllDayEvent(midnightUtc7, null)).toBe(true);
        expect(formatEventTime(midnightUtc7, null, ['No School'])).toBe('No School');
        expect(formatEventTime(midnightUtc7, null, ['Observed Day'])).toBe('All Day');

        const startTimed = '2026-12-10T22:00:00.000Z';
        const endTimed = '2026-12-10T23:30:00.000Z';
        expect(isAllDayEvent(startTimed, endTimed)).toBe(false);
        expect(formatEventTime(startTimed, endTimed)).toBe('3:00 PM – 4:30 PM');
    });

    it('renders multi-day events on start day, end day, and today if ongoing', () => {
        const ev = {
            date: '2026-12-10T07:00:00.000Z',
            endDate: '2026-12-13T06:59:59.000Z',
        };
        vi.setSystemTime(new Date('2026-12-11T19:00:00.000Z')); // Dec 11 noon school time

        expect(isEventOnDay(ev, new Date(2026, 11, 10))).toBe(true);
        expect(isEventOnDay(ev, new Date(2026, 11, 11))).toBe(true); // ongoing today
        expect(isEventOnDay(ev, new Date(2026, 11, 12))).toBe(true); // end date
        expect(isEventOnDay(ev, new Date(2026, 11, 13))).toBe(false);
    });

    it('detects schedule modes without misclassifying midnight-starting timed events', () => {
        // Midnight start with explicit timed end -> stays timed (12:00 AM - 1:30 AM)
        expect(detectScheduleMode('2026-12-10T07:00:00.000Z', '2026-12-10T08:30:00.000Z', [])).toBe('timed');
        // Midnight start with multi-day non-midnight end -> stays timed
        expect(detectScheduleMode('2026-12-10T07:00:00.000Z', '2026-12-11T21:00:00.000Z', [])).toBe('timed');
        // Midnight start with null or 23:59 end -> observance / holiday
        expect(detectScheduleMode('2026-12-10T07:00:00.000Z', null, ['Observed Day'])).toBe('observance');
        expect(detectScheduleMode('2026-12-10T07:00:00.000Z', '2026-12-13T06:59:59.000Z', ['No School'])).toBe('holiday');
        // 8 AM - 5 PM -> allDay
        expect(detectScheduleMode('2026-12-10T15:00:00.000Z', '2026-12-11T00:00:00.000Z', [])).toBe('allDay');
    });

    it('keeps midnight-bounded multi-day all-day events live through final school day end', () => {
        const multiAllDayStart = '2026-12-08T07:00:00.000Z';
        const multiAllDayEndMidnight = '2026-12-10T07:00:00.000Z';
        // Dec 10 at 2:00 PM school time (21:00Z) should still be live
        vi.setSystemTime(new Date('2026-12-10T21:00:00.000Z'));
        expect(isEventLive(multiAllDayStart, multiAllDayEndMidnight)).toBe(true);
        // Dec 11 at 00:00:00 school time (07:00Z) -> no longer live
        vi.setSystemTime(new Date('2026-12-11T07:00:00.000Z'));
        expect(isEventLive(multiAllDayStart, multiAllDayEndMidnight)).toBe(false);
    });
});
