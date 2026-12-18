import { isAllDayEvent, endOfSchoolDay } from './timeUtils';

export interface BaseEvent {
    id: string;
    title: string;
    date: string | Date;
    endDate?: string | Date | null;
    clubId?: string | null;
    recurring?: string | null;
    seriesId?: string | null;
}

/**
 * Returns a canonical key identifying a recurring series.
 * Prefers `seriesId` when present, falling back to `title + clubId + recurring`
 * for legacy rows that predate `seriesId`.
 */
export function getRecurringSeriesKey(
    ev: Pick<BaseEvent, 'title' | 'clubId' | 'recurring' | 'seriesId'>
): string {
    if (ev.seriesId) {
        return `series:${ev.seriesId}`;
    }
    return `legacy:${ev.title.trim().toLowerCase()}|${ev.clubId || 'none'}|${ev.recurring || ''}`;
}

/**
 * Checks whether two recurring events belong to the same recurring series,
 * matching by `seriesId` first when present and falling back to legacy fields.
 */
export function isSameRecurringSeries(
    a: Pick<BaseEvent, 'title' | 'clubId' | 'recurring' | 'seriesId'>,
    b: Pick<BaseEvent, 'title' | 'clubId' | 'recurring' | 'seriesId'>
): boolean {
    if (!a.recurring || !b.recurring) return false;
    if (a.seriesId && b.seriesId) {
        return a.seriesId === b.seriesId;
    }
    if (a.seriesId || b.seriesId) {
        return false;
    }
    return (
        a.title.trim().toLowerCase() === b.title.trim().toLowerCase() &&
        (a.clubId || null) === (b.clubId || null) &&
        a.recurring === b.recurring
    );
}

/**
 * Filters a list of events such that for any recurring series:
 * - Past occurrences are preserved for calendar history browsing.
 * - Only the SINGLE next upcoming occurrence is shown in the future.
 * - Once that date passes, the next upcoming occurrence automatically takes its place.
 */
export function filterRecurringEvents<T extends BaseEvent>(events: T[]): T[] {
    if (!Array.isArray(events)) return [];

    const now = new Date();

    const seenRecurringSeries = new Set<string>();

    const sorted = [...events].sort((a, b) => {
        const timeA = typeof a.date === 'string' ? new Date(a.date).getTime() : (a.date instanceof Date ? a.date.getTime() : 0);
        const timeB = typeof b.date === 'string' ? new Date(b.date).getTime() : (b.date instanceof Date ? b.date.getTime() : 0);
        return timeA - timeB;
    });

    return sorted.filter(ev => {
        if (!ev.recurring) {
            return true;
        }

        const evStart = typeof ev.date === 'string' ? new Date(ev.date) : (ev.date instanceof Date ? ev.date : new Date());
        const evEnd = ev.endDate ? (typeof ev.endDate === 'string' ? new Date(ev.endDate) : (ev.endDate instanceof Date ? ev.endDate : evStart)) : null;

        // Match Dashboard/ClubPage/backend upcoming definition: endOfSchoolDay for all-day
        // (including midnight multi-day endDate), explicit endDate for timed, or +1h fallback
        const effectiveEnd = isAllDayEvent(evStart, evEnd)
            ? endOfSchoolDay(evEnd ?? evStart)
            : (evEnd ?? new Date(evStart.getTime() + 60 * 60 * 1000));
        const isPast = effectiveEnd < now;

        if (isPast) {
            return true;
        }

        const seriesKey = getRecurringSeriesKey(ev);
        if (seenRecurringSeries.has(seriesKey)) {
            return false;
        }

        seenRecurringSeries.add(seriesKey);
        return true;
    });
}
