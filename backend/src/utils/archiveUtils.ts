import { Prisma } from '@prisma/client';
import { format } from 'date-fns';
import { toZonedTime, fromZonedTime } from 'date-fns-tz';

export const SCHOOL_TZ = 'Etc/GMT+7';

export const getTodaySchoolMidnight = (now: Date = new Date()): Date => {
    const dayKey = format(toZonedTime(now, SCHOOL_TZ), 'yyyy-MM-dd');
    return fromZonedTime(`${dayKey}T00:00:00.000`, SCHOOL_TZ);
};

export const buildUpcomingEventsWhere = (now: Date = new Date()): Prisma.EventWhereInput => {
    const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000);
    const todaySchoolMidnight = getTodaySchoolMidnight(now);
    return {
        OR: [
            { date: { gte: oneHourAgo }, endDate: null },
            { endDate: { gte: now } },
            { date: todaySchoolMidnight, endDate: null },
        ],
    };
};

/**
 * Returns the archive cutoff instant: the earlier of the current academic
 * school year start (July 1 in school time) or 90 days ago, so recent events
 * never abruptly disappear at the turn of a semester/summer.
 */
export const getArchiveCutoffDate = (now: Date = new Date()): Date => {
    const zoned = toZonedTime(now, SCHOOL_TZ);
    const startYear = zoned.getMonth() >= 6 ? zoned.getFullYear() : zoned.getFullYear() - 1;
    const schoolYearStart = fromZonedTime(`${startYear}-07-01T00:00:00.000`, SCHOOL_TZ);
    const ninetyDaysAgo = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
    return schoolYearStart.getTime() < ninetyDaysAgo.getTime() ? schoolYearStart : ninetyDaysAgo;
};

export const buildActiveEventsWhere = (cutoff: Date): Prisma.EventWhereInput => ({
    OR: [
        { date: { gte: cutoff } },
        { endDate: { gte: cutoff } },
    ],
});

export const buildArchivedEventsWhere = (cutoff: Date): Prisma.EventWhereInput => ({
    date: { lt: cutoff },
    OR: [
        { endDate: null },
        { endDate: { lt: cutoff } },
    ],
});
