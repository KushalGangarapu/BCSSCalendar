import { Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { v4 as uuidv4 } from 'uuid';
import { prisma } from '../prismaClient';
import { addDays, format } from 'date-fns';
import { toZonedTime, fromZonedTime } from 'date-fns-tz';
import { clearCache, getCache, getCacheGeneration, setCache } from '../utils/cache';
import { getArchiveCutoffDate, isUpcomingEventAt, buildActiveEventsWhere, buildArchivedEventsWhere, buildUpcomingEventsWhere } from '../utils/archiveUtils';
import { dispatchEventPushNotifications } from '../utils/pushService';

const VALID_RECURRING = ['weekly', 'biweekly', 'monthly'] as const;
type Recurring = (typeof VALID_RECURRING)[number];

const MAX_TITLE_LENGTH = 200;
const MAX_DESCRIPTION_LENGTH = 5000;
const MAX_LOCATION_LENGTH = 200;
const MAX_TAGS_COUNT = 20;
const MAX_TAG_LENGTH = 64;

const isRecurring = (value: unknown): value is Recurring =>
    typeof value === 'string' && (VALID_RECURRING as readonly string[]).includes(value);

const buildSeriesWhere = (event: {
    seriesId: string | null;
    title: string;
    clubId: string | null;
    recurring: string | null;
}): Prisma.EventWhereInput =>
    event.seriesId
        ? { seriesId: event.seriesId }
        : { title: event.title, clubId: event.clubId, recurring: event.recurring, seriesId: null };

type ValidatedEventInput =
    | {
          ok: true;
          data: {
              title: string;
              date: Date;
              endDate: Date | null;
              description: string | null;
              clubId: string | null;
              recurring: Recurring | null;
              tags: string[];
              recurrenceEndDate: unknown;
          };
      }
    | { ok: false; status: number; error: string };

const validateEventInput = (body: Record<string, unknown> | undefined): ValidatedEventInput => {
    const { title, date, endDate, description, clubId, recurring, tags, location, recurrenceEndDate } = body ?? {};

    if (typeof title !== 'string' || !title.trim()) {
        return { ok: false, status: 400, error: 'Missing required fields: title and date' };
    }
    const trimmedTitle = title.trim();
    if (trimmedTitle.length > MAX_TITLE_LENGTH) {
        return { ok: false, status: 400, error: `Title must be ${MAX_TITLE_LENGTH} characters or fewer` };
    }

    if (date === undefined || date === null || date === '') {
        return { ok: false, status: 400, error: 'Missing required fields: title and date' };
    }
    if (typeof date !== 'string' && typeof date !== 'number' && !(date instanceof Date)) {
        return { ok: false, status: 400, error: 'Invalid date' };
    }
    const parsedDate = new Date(date);
    if (isNaN(parsedDate.getTime())) {
        return { ok: false, status: 400, error: 'Invalid date' };
    }

    let parsedEndDate: Date | null = null;
    if (endDate !== undefined && endDate !== null && endDate !== '') {
        if (typeof endDate !== 'string' && typeof endDate !== 'number' && !(endDate instanceof Date)) {
            return { ok: false, status: 400, error: 'Invalid endDate' };
        }
        parsedEndDate = new Date(endDate);
        if (isNaN(parsedEndDate.getTime())) {
            return { ok: false, status: 400, error: 'Invalid endDate' };
        }
        if (parsedEndDate.getTime() < parsedDate.getTime()) {
            return { ok: false, status: 400, error: 'End date/time must be on or after start date/time' };
        }
    }

    let normalizedDescription: string | null = null;
    if (description !== undefined && description !== null) {
        if (typeof description !== 'string') {
            return { ok: false, status: 400, error: 'Description must be a string' };
        }
        if (description.length > MAX_DESCRIPTION_LENGTH) {
            return { ok: false, status: 400, error: `Description must be ${MAX_DESCRIPTION_LENGTH} characters or fewer` };
        }
        normalizedDescription = description;
    }

    if (location !== undefined && location !== null) {
        if (typeof location !== 'string') {
            return { ok: false, status: 400, error: 'Location must be a string' };
        }
        if (location.trim().length > MAX_LOCATION_LENGTH) {
            return { ok: false, status: 400, error: `Location must be ${MAX_LOCATION_LENGTH} characters or fewer` };
        }
    }

    let normalizedRecurring: Recurring | null = null;
    if (recurring !== undefined && recurring !== null && recurring !== '') {
        if (!isRecurring(recurring)) {
            return { ok: false, status: 400, error: 'Invalid recurring value' };
        }
        normalizedRecurring = recurring;
    }

    let normalizedTags: string[] = [];
    if (tags !== undefined && tags !== null) {
        if (!Array.isArray(tags)) {
            return { ok: false, status: 400, error: 'Tags must be an array of strings' };
        }
        if (tags.length > MAX_TAGS_COUNT) {
            return { ok: false, status: 400, error: `Cannot exceed ${MAX_TAGS_COUNT} tags` };
        }
        const seen = new Set<string>();
        for (const tag of tags) {
            if (typeof tag !== 'string' || !tag.trim()) {
                return { ok: false, status: 400, error: 'Each tag must be a non-empty string' };
            }
            const trimmedTag = tag.trim();
            if (trimmedTag.length > MAX_TAG_LENGTH) {
                return { ok: false, status: 400, error: `Each tag must be ${MAX_TAG_LENGTH} characters or fewer` };
            }
            if (!seen.has(trimmedTag)) {
                seen.add(trimmedTag);
                normalizedTags.push(trimmedTag);
            }
        }
    }

    let normalizedClubId: string | null = null;
    if (clubId !== undefined && clubId !== null && clubId !== '') {
        if (typeof clubId !== 'string') {
            return { ok: false, status: 400, error: 'Invalid clubId' };
        }
        normalizedClubId = clubId.trim() || null;
    }

    if (recurrenceEndDate !== undefined && recurrenceEndDate !== null && recurrenceEndDate !== '') {
        if (typeof recurrenceEndDate !== 'string' && typeof recurrenceEndDate !== 'number' && !(recurrenceEndDate instanceof Date)) {
            return { ok: false, status: 400, error: 'Invalid recurrenceEndDate' };
        }
        const parsedRecurrenceEnd = typeof recurrenceEndDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(recurrenceEndDate)
            ? fromZonedTime(`${recurrenceEndDate}T23:59:59.999`, SCHOOL_TZ)
            : new Date(recurrenceEndDate);
        if (isNaN(parsedRecurrenceEnd.getTime())) {
            return { ok: false, status: 400, error: 'Invalid recurrenceEndDate' };
        }
        if (normalizedRecurring && parsedRecurrenceEnd.getTime() < parsedDate.getTime()) {
            return { ok: false, status: 400, error: 'Recurrence end date must be on or after start date' };
        }
    }

    return {
        ok: true,
        data: {
            title: trimmedTitle,
            date: parsedDate,
            endDate: parsedEndDate,
            description: normalizedDescription,
            clubId: normalizedClubId,
            recurring: normalizedRecurring,
            tags: normalizedTags,
            recurrenceEndDate,
        },
    };
};

// School events always follow the school's wall clock, not the server's.
// BC adopted permanent UTC-7 ("Pacific Time", PCT) on Mar 8, 2026 — no more
// DST changes. We pin a FIXED offset zone rather than 'America/Vancouver'
// because runtimes with stale tzdata still apply Vancouver's old DST rules
// and would be an hour off for Nov 2026–Mar 2027 dates.
// ('Etc/GMT+7' is POSIX-style: the sign is inverted, so +7 means UTC-7.)
const SCHOOL_TZ = 'Etc/GMT+7';

const addOccurrences = (base: Date, count: number, freq: Recurring): Date => {
    const wall = new Date(schoolWallMs(base));
    if (freq === 'weekly') {
        wall.setUTCDate(wall.getUTCDate() + count * 7);
    } else if (freq === 'biweekly') {
        wall.setUTCDate(wall.getUTCDate() + count * 14);
    } else {
        const desiredMonth = wall.getUTCMonth() + count;
        const day = wall.getUTCDate();
        wall.setUTCDate(1);
        wall.setUTCMonth(desiredMonth);
        const daysInTargetMonth = new Date(Date.UTC(wall.getUTCFullYear(), wall.getUTCMonth() + 1, 0)).getUTCDate();
        wall.setUTCDate(Math.min(day, daysInTargetMonth));
    }
    return schoolWallToInstant(wall.getTime());
};

// End of the current academic school year (June 30th), in school-local time.
const schoolYearEnd = (base: Date): Date => {
    const zoned = toZonedTime(base, SCHOOL_TZ);
    const endYear = zoned.getMonth() >= 6 ? zoned.getFullYear() + 1 : zoned.getFullYear();
    return fromZonedTime(`${endYear}-06-30T23:59:59.999`, SCHOOL_TZ);
};

// Wall-clock milliseconds of `d` in school time, as a host-independent number.
// toZonedTime gives Vancouver's civil fields; parsing them back as UTC yields a
// value that can be diffed/shifted without the host timezone interfering.
const schoolWallMs = (d: Date): number =>
    new Date(`${format(toZonedTime(d, SCHOOL_TZ), "yyyy-MM-dd'T'HH:mm:ss.SSS")}Z`).getTime();

// Inverse of schoolWallMs: a school wall-clock timestamp -> real instant.
const schoolWallToInstant = (ms: number): Date =>
    fromZonedTime(new Date(ms).toISOString().replace('Z', ''), SCHOOL_TZ);

// A bare 'yyyy-MM-dd' recurrence cutoff means "through that school day" — parse
// it as Vancouver end-of-day. new Date('yyyy-MM-dd') would read UTC midnight,
// which lands the previous afternoon in Vancouver and silently drops the last
// occurrence.
const parseRecurrenceEnd = (value: unknown): Date | null => {
    if (value instanceof Date) return isNaN(value.getTime()) ? null : value;
    if (typeof value === 'number') {
        const d = new Date(value);
        return isNaN(d.getTime()) ? null : d;
    }
    if (typeof value !== 'string' || !value) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        return fromZonedTime(`${value}T23:59:59.999`, SCHOOL_TZ);
    }
    const d = new Date(value);
    return isNaN(d.getTime()) ? null : d;
};

/**
 * GET /api/events
 * Query params:
 *   - range: 'all' | 'upcoming' | 'active' | 'archived' (default: 'all')
 *   - page / limit: optional server-side pagination; when either is provided,
 *     returns { events, total, page, limit, totalPages, hasMore }.
 *     When omitted, returns the array directly for backward compatibility.
 *   - search: optional case-insensitive search string across title/description/club name
 */
export const getEvents = async (req: Request, res: Response) => {
    try {
        const rawRange = typeof req.query.range === 'string' ? req.query.range : 'all';
        const range = ['all', 'upcoming', 'active', 'archived'].includes(rawRange) ? rawRange : 'all';
        const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
        const hasPagination = req.query.page !== undefined || req.query.limit !== undefined;

        if (!hasPagination && !search) {
            const cacheKey = `events_${range}`;
            const cached = getCache(cacheKey);
            if (cached) {
                res.setHeader('X-Cache', 'HIT');
                return res.json(cached);
            }
        }
        const cacheGen = getCacheGeneration();

        const now = new Date();
        const archiveCutoff = getArchiveCutoffDate(now);

        let rangeWhere: Prisma.EventWhereInput = {};
        if (range === 'upcoming') {
            rangeWhere = buildUpcomingEventsWhere(now);
        } else if (range === 'active') {
            rangeWhere = buildActiveEventsWhere(archiveCutoff);
        } else if (range === 'archived') {
            rangeWhere = buildArchivedEventsWhere(archiveCutoff);
        }

        const searchWhere: Prisma.EventWhereInput = search
            ? {
                  OR: [
                      { title: { contains: search, mode: 'insensitive' } },
                      { description: { contains: search, mode: 'insensitive' } },
                      { club: { name: { contains: search, mode: 'insensitive' } } },
                  ],
              }
            : {};

        const where: Prisma.EventWhereInput =
            Object.keys(rangeWhere).length > 0 && Object.keys(searchWhere).length > 0
                ? { AND: [rangeWhere, searchWhere] }
                : Object.keys(rangeWhere).length > 0
                    ? rangeWhere
                    : searchWhere;

        const orderBy: Prisma.EventOrderByWithRelationInput = {
            date: range === 'archived' ? 'desc' : 'asc',
        };

        if (hasPagination) {
            const parsedPage = Number.parseInt(String(req.query.page ?? '1'), 10);
            const parsedLimit = Number.parseInt(String(req.query.limit ?? '50'), 10);
            const page = Number.isFinite(parsedPage) && parsedPage > 0 ? Math.min(parsedPage, 100000) : 1;
            const limit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? Math.min(parsedLimit, 200) : 50;
            const skip = (page - 1) * limit;

            if (range === 'upcoming') {
                const candidates = await prisma.event.findMany({
                    where,
                    include: { club: true },
                    orderBy,
                });
                const filtered = candidates.filter(e => isUpcomingEventAt(e, now));
                const total = filtered.length;
                const events = filtered.slice(skip, skip + limit);
                const totalPages = Math.max(1, Math.ceil(total / limit));
                res.setHeader('X-Cache', 'BYPASS');
                return res.json({
                    events,
                    total,
                    page,
                    limit,
                    totalPages,
                    hasMore: page < totalPages,
                });
            }

            const [events, total] = await Promise.all([
                prisma.event.findMany({
                    where,
                    include: { club: true },
                    orderBy,
                    skip,
                    take: limit,
                }),
                prisma.event.count({ where }),
            ]);

            const totalPages = Math.max(1, Math.ceil(total / limit));
            res.setHeader('X-Cache', 'BYPASS');
            return res.json({
                events,
                total,
                page,
                limit,
                totalPages,
                hasMore: page < totalPages,
            });
        }

        const rawEvents = await prisma.event.findMany({
            where,
            include: { club: true },
            orderBy,
        });
        const events = range === 'upcoming'
            ? rawEvents.filter(e => isUpcomingEventAt(e, now))
            : rawEvents;
        if (!search) {
            setCache(`events_${range}`, events, cacheGen);
        }
        res.setHeader('X-Cache', 'MISS');
        res.json(events);
    } catch (error) {
        console.error('Error fetching events:', error);
        res.status(500).json({ error: 'Failed to fetch events' });
    }
};

export const createEvent = async (req: Request, res: Response) => {
    const validated = validateEventInput(req.body);
    if (!validated.ok) {
        res.status(validated.status).json({ error: validated.error });
        return;
    }

    const {
        title,
        date: baseDate,
        endDate: baseEndDate,
        description,
        clubId,
        recurring: recurringValue,
        tags,
        recurrenceEndDate,
    } = validated.data;

    try {
        // Confirm the club exists if clubId is provided.
        if (clubId) {
            const club = await prisma.club.findUnique({ where: { id: clubId }, select: { id: true } });
            if (!club) {
                res.status(404).json({ error: 'Hosting club not found' });
                return;
            }
        }

        // Calculate repeatUntil (recurrence end date) vs same-day occurrence duration
        let repeatUntil: Date | null = null;
        let occurrenceDurationMs: number | null = null;

        if (recurringValue) {
            if (recurrenceEndDate) {
                const parsedUntil = parseRecurrenceEnd(recurrenceEndDate);
                if (parsedUntil) repeatUntil = parsedUntil;
            }

            if (baseEndDate) {
                const diffMs = baseEndDate.getTime() - baseDate.getTime();
                if (diffMs > 0) {
                    occurrenceDurationMs = diffMs;
                }
            }

            // Default to the end of the current academic school year (June 30th) if no repeatUntil is set
            if (!repeatUntil) {
                repeatUntil = schoolYearEnd(baseDate);
            }
        } else if (baseEndDate) {
            occurrenceDurationMs = Math.max(0, baseEndDate.getTime() - baseDate.getTime());
        }

        const seriesId = recurringValue ? uuidv4() : null;
        const newEvents: Prisma.EventCreateManyInput[] = [];
        let i = 0;
        const maxInstances = recurringValue === 'weekly' ? 52 : (recurringValue === 'biweekly' ? 26 : (recurringValue === 'monthly' ? 24 : 1));

        while (i < maxInstances) {
            const eventDate = recurringValue ? addOccurrences(baseDate, i, recurringValue) : baseDate;

            if (repeatUntil && eventDate > repeatUntil && i > 0) {
                break;
            }

            const occurrenceEndDate = occurrenceDurationMs !== null
                ? new Date(eventDate.getTime() + occurrenceDurationMs)
                : null;

            newEvents.push({
                title,
                date: eventDate,
                endDate: occurrenceEndDate,
                description,
                clubId,
                recurring: recurringValue,
                seriesId,
                tags,
            });

            i++;
            if (!recurringValue) break;
        }

        await prisma.event.createMany({ data: newEvents });
        clearCache();

        void dispatchEventPushNotifications({
            title,
            date: baseDate,
            clubId,
            tags,
        });

        res.status(201).json({ message: 'Event(s) created successfully', count: newEvents.length, seriesId });
    } catch (error) {
        console.error('Error creating event:', error);
        res.status(500).json({ error: 'Failed to create event' });
    }
};

export const deleteEvent = async (req: Request, res: Response) => {
    const { id } = req.params;
    const { allFuture } = req.query;

    try {
        const event = await prisma.event.findUnique({ where: { id: id as string } });
        if (!event) {
            res.status(404).json({ error: 'Event not found' });
            return;
        }

        if (allFuture === 'true' && event.recurring) {
            await prisma.event.deleteMany({
                where: {
                    ...buildSeriesWhere(event),
                    date: { gte: event.date }
                }
            });
        } else {
            await prisma.event.delete({ where: { id: id as string } });
        }
        clearCache();
        res.json({ message: 'Event deleted successfully' });
    } catch (error) {
        console.error('Error deleting event:', error);
        res.status(500).json({ error: 'Failed to delete event' });
    }
};

export const getEventById = async (req: Request, res: Response) => {
    const { id } = req.params;
    try {
        const cacheKey = `event_${id}`;
        const cached = getCache(cacheKey);
        if (cached) {
            res.setHeader('X-Cache', 'HIT');
            return res.json(cached);
        }

        const cacheGen = getCacheGeneration();
        const event = await prisma.event.findUnique({
            where: { id: id as string },
            include: { club: true }
        });
        if (!event) {
            res.status(404).json({ error: 'Event not found' });
            return;
        }

        let recurrenceEndDate: Date | null = null;
        if (event.recurring) {
            const lastEvent = await prisma.event.findFirst({
                where: {
                    ...buildSeriesWhere(event),
                    date: { gte: event.date }
                },
                orderBy: { date: 'desc' }
            });
            if (lastEvent) {
                recurrenceEndDate = lastEvent.endDate || lastEvent.date;
            }
        }

        const eventData = {
            ...event,
            recurrenceEndDate
        };

        setCache(cacheKey, eventData, cacheGen);
        res.setHeader('X-Cache', 'MISS');
        res.json(eventData);
    } catch (error) {
        console.error('Error fetching event by id:', error);
        res.status(500).json({ error: 'Failed to fetch event details' });
    }
};

export const updateEvent = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params;
    const { allFuture } = req.query;

    const validated = validateEventInput(req.body);
    if (!validated.ok) {
        res.status(validated.status).json({ error: validated.error });
        return;
    }

    const {
        title,
        date: newDate,
        endDate: newEndDate,
        description,
        clubId,
        recurring: recurringValue,
        tags,
        recurrenceEndDate,
    } = validated.data;

    try {
        if (clubId) {
            const club = await prisma.club.findUnique({ where: { id: clubId }, select: { id: true } });
            if (!club) {
                res.status(404).json({ error: 'Hosting club not found' });
                return;
            }
        }

        const originalEvent = await prisma.event.findUnique({ where: { id: id as string } });
        if (!originalEvent) {
            res.status(404).json({ error: 'Event not found' });
            return;
        }

        if (allFuture === 'true' && originalEvent.recurring) {
            // Find all future events in the series starting from this event's original date
            const futureEvents = await prisma.event.findMany({
                where: {
                    ...buildSeriesWhere(originalEvent),
                    date: { gte: originalEvent.date }
                },
                orderBy: { date: 'asc' }
            });

            // Parse recurrence cutoff date if provided
            let repeatUntil: Date | null = null;
            if (recurrenceEndDate) {
                const parsedUntil = parseRecurrenceEnd(recurrenceEndDate);
                if (parsedUntil) repeatUntil = parsedUntil;
            }

            const duration = newEndDate ? Math.max(0, newEndDate.getTime() - newDate.getTime()) : null;
            // Shift occurrences by the wall-clock delta in school time so each
            // keeps its local time even when the move crosses a DST boundary —
            // a fixed instant delta would drift an hour past Nov 1 / Mar 8.
            const offset = schoolWallMs(newDate) - schoolWallMs(originalEvent.date);

            // If recurrence was cancelled (changed to one-time)
            if (!recurringValue) {
                const toDeleteIds = futureEvents.filter(ev => ev.id !== originalEvent.id).map(ev => ev.id);
                await prisma.$transaction([
                    prisma.event.update({
                        where: { id: originalEvent.id },
                        data: {
                            title,
                            date: newDate,
                            endDate: duration !== null ? new Date(newDate.getTime() + duration) : null,
                            description,
                            clubId,
                            recurring: null,
                            seriesId: null,
                            tags,
                        }
                    }),
                    ...(toDeleteIds.length > 0 ? [prisma.event.deleteMany({ where: { id: { in: toDeleteIds } } })] : [])
                ]);
            } else {
                // Updating recurring series: split with a fresh seriesId when earlier
                // occurrences remain untouched so the old and new slices don't merge.
                const earlierOccurrence = await prisma.event.findFirst({
                    where: {
                        ...buildSeriesWhere(originalEvent),
                        date: { lt: originalEvent.date },
                    },
                    select: { id: true },
                });
                const activeSeriesId = earlierOccurrence
                    ? uuidv4()
                    : (originalEvent.seriesId || uuidv4());
                const updates: Prisma.PrismaPromise<unknown>[] = [];
                const toDeleteIds: string[] = [];
                let latestEventDate = newDate;

                // Changing the cadence (e.g. weekly -> monthly) invalidates the spacing
                // of every existing occurrence — keep only the edited event and
                // regenerate the rest on the new cadence below.
                const cadenceChanged = recurringValue !== originalEvent.recurring;

                for (const ev of futureEvents) {
                    if (cadenceChanged && ev.id !== originalEvent.id) {
                        toDeleteIds.push(ev.id);
                        continue;
                    }
                    const shiftedDate = schoolWallToInstant(schoolWallMs(ev.date) + offset);

                    // If cutoff date is set and this shifted instance is past the cutoff (and it's not the initial event)
                    if (repeatUntil && shiftedDate > repeatUntil && ev.id !== originalEvent.id) {
                        toDeleteIds.push(ev.id);
                    } else {
                        const shiftedEndDate = duration !== null ? new Date(shiftedDate.getTime() + duration) : null;
                        updates.push(
                            prisma.event.update({
                                where: { id: ev.id },
                                data: {
                                    title,
                                    date: shiftedDate,
                                    endDate: shiftedEndDate,
                                    description,
                                    clubId,
                                    recurring: recurringValue,
                                    seriesId: activeSeriesId,
                                    tags,
                                }
                            })
                        );
                        if (shiftedDate > latestEventDate) {
                            latestEventDate = shiftedDate;
                        }
                    }
                }

                if (cadenceChanged && !repeatUntil) {
                    repeatUntil = schoolYearEnd(newDate);
                }

                // Generate occurrences: a cadence change rebuilds the whole series forward
                // from the edited date; otherwise only extend when the cutoff was pushed out.
                const newCreatedOccurrences: Prisma.EventCreateManyInput[] = [];
                if (repeatUntil && (cadenceChanged || repeatUntil > latestEventDate)) {
                    let nextInstanceIndex = 1;
                    const maxInstances = recurringValue === 'weekly' ? 52 : (recurringValue === 'biweekly' ? 26 : 24);

                    while (nextInstanceIndex < maxInstances) {
                        const candidateDate = addOccurrences(newDate, nextInstanceIndex, recurringValue);

                        if (candidateDate > repeatUntil) {
                            break;
                        }

                        if (cadenceChanged || candidateDate > latestEventDate) {
                            newCreatedOccurrences.push({
                                title,
                                date: candidateDate,
                                endDate: duration !== null ? new Date(candidateDate.getTime() + duration) : null,
                                description,
                                clubId,
                                recurring: recurringValue,
                                seriesId: activeSeriesId,
                                tags,
                            });
                        }
                        nextInstanceIndex++;
                    }
                }

                const transactionOps: Prisma.PrismaPromise<unknown>[] = [...updates];
                if (toDeleteIds.length > 0) {
                    transactionOps.push(prisma.event.deleteMany({ where: { id: { in: toDeleteIds } } }));
                }
                if (newCreatedOccurrences.length > 0) {
                    transactionOps.push(prisma.event.createMany({ data: newCreatedOccurrences }));
                }

                await prisma.$transaction(transactionOps);
            }
        } else {
            // If it was part of a recurring series and we only edit this instance,
            // set recurring & seriesId to null to decouple it from future cascading edits/deletions.
            const isDecoupling = Boolean(originalEvent.recurring && allFuture !== 'true');
            const updatedRecurring = isDecoupling ? null : recurringValue;

            // Turning a one-off event into a recurring series must actually create the
            // occurrences — previously the flag was saved but no instances were generated.
            let updatedSeriesId: string | null = null;
            const spawned: Prisma.EventCreateManyInput[] = [];
            if (updatedRecurring && !originalEvent.recurring) {
                updatedSeriesId = uuidv4();
                let repeatUntil: Date | null = null;
                if (recurrenceEndDate) {
                    const parsedUntil = parseRecurrenceEnd(recurrenceEndDate);
                    if (parsedUntil) repeatUntil = parsedUntil;
                }
                if (!repeatUntil) repeatUntil = schoolYearEnd(newDate);

                const duration = newEndDate ? Math.max(0, newEndDate.getTime() - newDate.getTime()) : null;
                const maxInstances = updatedRecurring === 'weekly' ? 52 : (updatedRecurring === 'biweekly' ? 26 : 24);
                for (let i = 1; i < maxInstances; i++) {
                    const occurrenceDate = addOccurrences(newDate, i, updatedRecurring);
                    if (occurrenceDate > repeatUntil) break;
                    spawned.push({
                        title,
                        date: occurrenceDate,
                        endDate: duration !== null ? new Date(occurrenceDate.getTime() + duration) : null,
                        description,
                        clubId,
                        recurring: updatedRecurring,
                        seriesId: updatedSeriesId,
                        tags,
                    });
                }
            }

            await prisma.$transaction([
                prisma.event.update({
                    where: { id: id as string },
                    data: {
                        title,
                        date: newDate,
                        endDate: newEndDate,
                        description,
                        clubId,
                        recurring: updatedRecurring,
                        seriesId: updatedSeriesId,
                        tags,
                    }
                }),
                ...(spawned.length > 0 ? [prisma.event.createMany({ data: spawned })] : []),
            ]);
        }

        clearCache();
        res.json({ message: 'Event updated successfully' });
    } catch (error) {
        console.error('Error updating event:', error);
        res.status(500).json({ error: 'Failed to update event' });
    }
};

const escapeIcsText = (value: string): string =>
    value
        .replace(/\\/g, '\\\\')
        .replace(/\r\n|\r|\n/g, '\\n')
        .replace(/([,;])/g, '\\$1');

// Fold ICS content lines at 75 UTF-8 octets per RFC 5545 Section 3.1
const foldIcsLine = (line: string): string => {
    if (Buffer.byteLength(line, 'utf8') <= 75) return line;
    const segments: string[] = [];
    let current = '';
    let currentBytes = 0;

    for (const ch of line) {
        const chBytes = Buffer.byteLength(ch, 'utf8');
        if (currentBytes + chBytes > 75 && current.length > 0) {
            segments.push(current);
            current = ' ' + ch;
            currentBytes = 1 + chBytes;
        } else {
            current += ch;
            currentBytes += chBytes;
        }
    }
    if (current.length > 0) {
        segments.push(current);
    }
    return segments.join('\r\n');
};

export const getEventIcs = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params;
    try {
        const event = await prisma.event.findUnique({
            where: { id: id as string },
            include: { club: true }
        });
        if (!event) {
            res.status(404).json({ error: 'Event not found' });
            return;
        }

        const formatToUtcBasic = (d: Date): string => {
            const y = d.getUTCFullYear();
            const m = String(d.getUTCMonth() + 1).padStart(2, '0');
            const day = String(d.getUTCDate()).padStart(2, '0');
            const h = String(d.getUTCHours()).padStart(2, '0');
            const min = String(d.getUTCMinutes()).padStart(2, '0');
            const s = String(d.getUTCSeconds()).padStart(2, '0');
            return `${y}${m}${day}T${h}${min}${s}Z`;
        };

        const getFallbackEndDate = (d: Date): Date => {
            const fallback = new Date(d);
            fallback.setUTCHours(fallback.getUTCHours() + 1);
            return fallback;
        };

        // All-day events are exported as floating VALUE=DATE so calendar apps
        // pin them to the school's calendar day regardless of the device timezone
        const isAllDay = (() => {
            const s = toZonedTime(event.date, SCHOOL_TZ);
            if (s.getHours() !== 0 || s.getMinutes() !== 0) return false;
            if (!event.endDate) return true;
            const e = toZonedTime(event.endDate, SCHOOL_TZ);
            return (e.getHours() === 0 && e.getMinutes() === 0) || (e.getHours() === 23 && e.getMinutes() === 59);
        })();

        const start = formatToUtcBasic(event.date);
        const end = formatToUtcBasic(event.endDate || getFallbackEndDate(event.date));
        const stamp = formatToUtcBasic(new Date());
        const cleanTitle = escapeIcsText(event.title);
        const descText = `${event.description || ''}\n\nHosted by: ${event.club?.name || 'School Event'}`;
        const cleanDesc = escapeIcsText(descText);

        const icsLines = [
            'BEGIN:VCALENDAR',
            'VERSION:2.0',
            'PRODID:-//BCSS Calendar//Event//EN',
            'BEGIN:VEVENT',
            `UID:${event.id}`,
            `DTSTAMP:${stamp}`
        ];

        if (isAllDay) {
            const startDay = toZonedTime(event.date, SCHOOL_TZ);
            // VALUE=DATE DTEND is exclusive — the day after the last day
            const endDay = event.endDate ? toZonedTime(event.endDate, SCHOOL_TZ) : startDay;
            icsLines.push(
                `DTSTART;VALUE=DATE:${format(startDay, 'yyyyMMdd')}`,
                `DTEND;VALUE=DATE:${format(addDays(endDay, 1), 'yyyyMMdd')}`
            );
        } else {
            icsLines.push(`DTSTART:${start}`, `DTEND:${end}`);
        }

        if (event.recurring) {
            const lastEvent = await prisma.event.findFirst({
                where: {
                    ...buildSeriesWhere(event),
                    date: { gte: event.date }
                },
                orderBy: { date: 'desc' }
            });

            let freq = 'WEEKLY';
            let interval = '';
            if (event.recurring === 'weekly') {
                freq = 'WEEKLY';
            } else if (event.recurring === 'biweekly') {
                freq = 'WEEKLY';
                interval = ';INTERVAL=2';
            } else if (event.recurring === 'monthly') {
                freq = 'MONTHLY';
            }

            let untilStr = '';
            if (lastEvent) {
                // UNTIL value type must match DTSTART — DATE for all-day, DATE-TIME(UTC) otherwise.
                // Per RFC 5545, UNTIL bounds occurrence start times (DTSTART) inclusively, so use
                // lastEvent.date rather than lastEvent.endDate / +1h fallback.
                if (isAllDay) {
                    untilStr = `;UNTIL=${format(toZonedTime(lastEvent.date, SCHOOL_TZ), 'yyyyMMdd')}`;
                } else {
                    untilStr = `;UNTIL=${formatToUtcBasic(lastEvent.date)}`;
                }
            }

            icsLines.push(`RRULE:FREQ=${freq}${interval}${untilStr}`);
        }

        icsLines.push(
            `SUMMARY:${cleanTitle}`,
            `DESCRIPTION:${cleanDesc}`,
            'END:VEVENT',
            'END:VCALENDAR'
        );

        const icsContent = icsLines.map(foldIcsLine).join('\r\n');

        const safeFilename = event.title.replace(/[^a-z0-9]+/gi, '_').replace(/^_+|_+$/g, '').toLowerCase() || 'event';
        res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
        res.setHeader('Content-Disposition', `inline; filename="${safeFilename}.ics"`);
        res.send(icsContent);
    } catch (error) {
        console.error('Error exporting event to ICS:', error);
        res.status(500).json({ error: 'Failed to generate calendar file' });
    }
};

