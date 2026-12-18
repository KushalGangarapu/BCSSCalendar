import { Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { prisma } from '../prismaClient';
import { clearCache, getCache, getCacheGeneration, setCache } from '../utils/cache';
import { getArchiveCutoffDate, getTodaySchoolMidnight, isUpcomingEventAt, buildActiveEventsWhere, buildArchivedEventsWhere, buildUpcomingEventsWhere } from '../utils/archiveUtils';

// Recurring series are identified by seriesId when present, falling back to
// title + clubId + cadence for legacy rows where seriesId is null.
const seriesKey = (e: { seriesId?: string | null; title: string; clubId: string | null; recurring: string | null }) =>
    e.seriesId
        ? `series:${e.seriesId}`
        : `${e.title.trim().toLowerCase()}|${e.clubId ?? 'none'}|${e.recurring}`;

// Counts upcoming events with each recurring series counting once, so a weekly
// series with 40 future occurrences reads as 1 — matching the deduplicated
// list views on the frontend.
const countDistinctSeries = <T extends { seriesId?: string | null; title: string; clubId: string | null; recurring: string | null }>(events: T[]): number => {
    const seenSeries = new Set<string>();
    let count = 0;
    for (const e of events) {
        if (!e.recurring) { count++; continue; }
        const key = seriesKey(e);
        if (!seenSeries.has(key)) { seenSeries.add(key); count++; }
    }
    return count;
};

const countUpcomingEvents = async (now: Date): Promise<number> => {
    const dayStartLookback = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const todaySchoolMidnight = getTodaySchoolMidnight(now);
    const candidates = await prisma.event.findMany({
        where: {
            OR: [{ date: { gte: dayStartLookback } }, { endDate: { gte: todaySchoolMidnight } }],
        },
        select: { date: true, endDate: true, seriesId: true, title: true, clubId: true, recurring: true },
    });
    return countDistinctSeries(candidates.filter((e) => isUpcomingEventAt(e, now)));
};

const RESERVED_MARKER_CATEGORIES = new Set(['no school', 'observed day', 'holiday']);
const DEFAULT_METRICS_ID = 'default-metrics';

const isReservedMarkerCategory = (category: string): boolean =>
    RESERVED_MARKER_CATEGORIES.has(category.trim().toLowerCase());

type NormalizeResult = { ok: true; value: string | null } | { ok: false; error: string };

const isValidHttpUrl = (value: string): boolean => {
    try {
        const parsed = new URL(value);
        return (
            (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
            !parsed.username &&
            !parsed.password &&
            parsed.hostname.includes('.')
        );
    } catch {
        return false;
    }
};

const normalizeSchemeLessUrl = (value: string): string | null => {
    if (!/^www\./i.test(value) && !(value.includes('/') && value.includes('.'))) {
        return null;
    }
    if (/\s/.test(value)) return null;
    const authority = value.split('/')[0] ?? '';
    if (authority.includes('@')) return null;
    const candidate = `https://${value}`;
    return isValidHttpUrl(candidate) ? new URL(candidate).toString() : null;
};

const normalizeInstagramLink = (raw: unknown): NormalizeResult => {
    if (raw === undefined || raw === null) return { ok: true, value: null };
    if (typeof raw !== 'string') return { ok: false, error: 'Instagram link must be a string' };

    const cleaned = raw.trim().replace(/\s*\((instagram|ig)\)\s*$/i, '').trim();
    if (!cleaned) return { ok: true, value: null };

    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(cleaned)) {
        if (!isValidHttpUrl(cleaned)) {
            return { ok: false, error: 'Instagram URL must use http or https' };
        }
        return { ok: true, value: new URL(cleaned).toString() };
    }

    if (/^(?:www\.)?(?:instagram\.com|instagr\.am)(?:\/.*)?$/i.test(cleaned)) {
        const candidate = `https://${cleaned}`;
        if (!isValidHttpUrl(candidate)) {
            return { ok: false, error: 'Invalid Instagram URL' };
        }
        return { ok: true, value: new URL(candidate).toString() };
    }

    const schemeLess = normalizeSchemeLessUrl(cleaned);
    if (schemeLess) {
        return { ok: true, value: schemeLess };
    }

    const handle = cleaned.replace(/^@+/, '').replace(/\/+$/, '');
    if (/^[a-zA-Z0-9._]{1,30}$/.test(handle)) {
        return { ok: true, value: `https://instagram.com/${handle}` };
    }

    return { ok: false, error: 'Invalid Instagram handle or URL' };
};

const normalizeDiscordLink = (raw: unknown): NormalizeResult => {
    if (raw === undefined || raw === null) return { ok: true, value: null };
    if (typeof raw !== 'string') return { ok: false, error: 'Discord link must be a string' };

    const cleaned = raw.trim().replace(/\s*\(discord\)\s*$/i, '').trim();
    if (!cleaned) return { ok: true, value: null };

    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(cleaned)) {
        if (!isValidHttpUrl(cleaned)) {
            return { ok: false, error: 'Discord URL must use http or https' };
        }
        return { ok: true, value: new URL(cleaned).toString() };
    }

    if (/^(?:www\.)?discord(?:app)?\.(?:gg|com)(?:\/.*)?$/i.test(cleaned)) {
        const candidate = `https://${cleaned}`;
        if (!isValidHttpUrl(candidate)) {
            return { ok: false, error: 'Invalid Discord URL' };
        }
        return { ok: true, value: new URL(candidate).toString() };
    }

    const schemeLess = normalizeSchemeLessUrl(cleaned);
    if (schemeLess) {
        return { ok: true, value: schemeLess };
    }

    const inviteMatch = cleaned.replace(/^\/+/, '').match(/^invite\/([a-zA-Z0-9-]{2,32})$/i);
    if (inviteMatch) {
        return { ok: true, value: `https://discord.gg/${inviteMatch[1]}` };
    }

    if (/^[a-zA-Z0-9-]{2,32}$/.test(cleaned.replace(/^\/+/, ''))) {
        return { ok: true, value: `https://discord.gg/${cleaned.replace(/^\/+/, '')}` };
    }

    return { ok: false, error: 'Invalid Discord invite or URL' };
};

const normalizeImageUrl = (raw: unknown): NormalizeResult => {
    if (raw === undefined || raw === null) return { ok: true, value: null };
    if (typeof raw !== 'string') return { ok: false, error: 'Image URL must be a string' };

    const trimmed = raw.trim();
    if (!trimmed) return { ok: true, value: null };

    if (!isValidHttpUrl(trimmed)) {
        return { ok: false, error: 'Image URL must be a valid http or https URL' };
    }
    return { ok: true, value: trimmed };
};

const isValidCategoryColor = (color: unknown): color is string => {
    if (typeof color !== 'string') return false;
    const trimmed = color.trim();
    return /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(trimmed)
        || /^var\(--bcss-[a-z0-9-]+\)$/i.test(trimmed);
};

export const getClubs = async (req: Request, res: Response) => {
    try {
        const cached = getCache('clubs');
        if (cached) {
            res.setHeader('X-Cache', 'HIT');
            return res.json(cached);
        }
        const cacheGen = getCacheGeneration();
        const clubs = await prisma.club.findMany({ orderBy: { name: 'asc' } });
        setCache('clubs', clubs, cacheGen);
        res.setHeader('X-Cache', 'MISS');
        res.json(clubs);
    } catch (error) {
        res.status(500).json({ error: 'Failed to fetch clubs' });
    }
};

export const getClubById = async (req: Request, res: Response) => {
    try {
        const id = req.params.id as string;
        const cacheKey = `club_${id}`;
        const cached = getCache(cacheKey);
        if (cached) {
            res.setHeader('X-Cache', 'HIT');
            return res.json(cached);
        }
        const cacheGen = getCacheGeneration();
        const club = await prisma.club.findUnique({
            where: { id },
            include: {
                events: {
                    orderBy: { date: 'asc' },
                },
            },
        });
        if (!club) {
            res.status(404).json({ error: 'Club not found' });
            return;
        }
        setCache(cacheKey, club, cacheGen);
        res.setHeader('X-Cache', 'MISS');
        res.json(club);
    } catch (error) {
        res.status(500).json({ error: 'Failed to fetch club details' });
    }
};

export const createClub = async (req: Request, res: Response) => {
    try {
        const { name, category, description, instagram, discord, imageUrl, isFeatured } = req.body ?? {};
        if (typeof name !== 'string' || !name.trim() || typeof category !== 'string' || !category.trim() || typeof description !== 'string' || !description.trim()) {
            return res.status(400).json({ error: 'Name, category, and description are required' });
        }

        const instagramResult = normalizeInstagramLink(instagram);
        if (!instagramResult.ok) return res.status(400).json({ error: instagramResult.error });

        const discordResult = normalizeDiscordLink(discord);
        if (!discordResult.ok) return res.status(400).json({ error: discordResult.error });

        const imageUrlResult = normalizeImageUrl(imageUrl);
        if (!imageUrlResult.ok) return res.status(400).json({ error: imageUrlResult.error });

        const trimmedCategory = category.trim();
        if (isReservedMarkerCategory(trimmedCategory)) {
            return res.status(400).json({ error: `"${trimmedCategory}" is a reserved schedule marker tag, not a club category` });
        }

        const club = await prisma.$transaction(async (tx) => {
            await tx.category.upsert({
                where: { name: trimmedCategory },
                update: {},
                create: { name: trimmedCategory }
            });

            return tx.club.create({
                data: {
                    name: name.trim(),
                    category: trimmedCategory,
                    description: description.trim(),
                    instagram: instagramResult.value,
                    discord: discordResult.value,
                    imageUrl: imageUrlResult.value,
                    isFeatured: Boolean(isFeatured)
                },
            });
        });
        clearCache();
        res.status(201).json(club);
    } catch (error: any) {
        if (error.code === 'P2002') {
            return res.status(409).json({ error: 'A club with that name already exists' });
        }
        res.status(500).json({ error: 'Failed to create club' });
    }
};

export const updateClub = async (req: Request, res: Response) => {
    try {
        const id = req.params.id as string;
        const { name, category, description, instagram, discord, imageUrl, isFeatured } = req.body ?? {};

        const updateData: Prisma.ClubUpdateInput = {};
        let nextCategory: string | null = null;

        if (name !== undefined) {
            if (typeof name !== 'string' || !name.trim()) {
                return res.status(400).json({ error: 'Club name cannot be empty' });
            }
            updateData.name = name.trim();
        }

        if (category !== undefined) {
            if (typeof category !== 'string' || !category.trim()) {
                return res.status(400).json({ error: 'Category cannot be empty' });
            }
            const trimmedCategory = category.trim();
            if (isReservedMarkerCategory(trimmedCategory)) {
                return res.status(400).json({ error: `"${trimmedCategory}" is a reserved schedule marker tag, not a club category` });
            }
            nextCategory = trimmedCategory;
            updateData.category = trimmedCategory;
        }

        if (description !== undefined) {
            if (typeof description !== 'string' || !description.trim()) {
                return res.status(400).json({ error: 'Description cannot be empty' });
            }
            updateData.description = description.trim();
        }

        if (instagram !== undefined) {
            const instagramResult = normalizeInstagramLink(instagram);
            if (!instagramResult.ok) return res.status(400).json({ error: instagramResult.error });
            updateData.instagram = instagramResult.value;
        }

        if (discord !== undefined) {
            const discordResult = normalizeDiscordLink(discord);
            if (!discordResult.ok) return res.status(400).json({ error: discordResult.error });
            updateData.discord = discordResult.value;
        }

        if (imageUrl !== undefined) {
            const imageUrlResult = normalizeImageUrl(imageUrl);
            if (!imageUrlResult.ok) return res.status(400).json({ error: imageUrlResult.error });
            updateData.imageUrl = imageUrlResult.value;
        }

        if (typeof isFeatured === 'boolean') {
            updateData.isFeatured = isFeatured;
        }

        const club = await prisma.$transaction(async (tx) => {
            if (nextCategory) {
                await tx.category.upsert({
                    where: { name: nextCategory },
                    update: {},
                    create: { name: nextCategory }
                });
            }
            return tx.club.update({
                where: { id },
                data: updateData,
            });
        });
        clearCache();
        res.json(club);
    } catch (error: any) {
        if (error.code === 'P2025') return res.status(404).json({ error: 'Club not found' });
        if (error.code === 'P2002') return res.status(409).json({ error: 'A club with that name already exists' });
        res.status(500).json({ error: 'Failed to update club' });
    }
};

export const toggleClubFeatured = async (req: Request, res: Response) => {
    try {
        const id = req.params.id as string;
        const currentClub = await prisma.club.findUnique({ where: { id } });
        if (!currentClub) {
            return res.status(404).json({ error: 'Club not found' });
        }

        const updatedClub = await prisma.club.update({
            where: { id },
            data: { isFeatured: !currentClub.isFeatured }
        });

        clearCache();
        res.json(updatedClub);
    } catch (error) {
        res.status(500).json({ error: 'Failed to toggle featured status' });
    }
};

export const deleteClub = async (req: Request, res: Response) => {
    try {
        const id = req.params.id as string;
        await prisma.$transaction([
            prisma.event.deleteMany({ where: { clubId: id } }),
            prisma.club.delete({ where: { id } }),
        ]);
        clearCache();
        res.json({ message: 'Club deleted' });
    } catch (error: any) {
        if (error.code === 'P2025') return res.status(404).json({ error: 'Club not found' });
        res.status(500).json({ error: 'Failed to delete club' });
    }
};

export const getCategories = async (req: Request, res: Response) => {
    try {
        const cached = getCache('categories');
        if (cached) {
            res.setHeader('X-Cache', 'HIT');
            return res.json(cached);
        }
        const cacheGen = getCacheGeneration();
        const categories = await prisma.category.findMany({ orderBy: { name: 'asc' } });
        setCache('categories', categories, cacheGen);
        res.setHeader('X-Cache', 'MISS');
        res.json(categories);
    } catch (error) {
        res.status(500).json({ error: 'Failed to fetch categories' });
    }
};

export const deleteCategory = async (req: Request, res: Response) => {
    try {
        const categoryName = req.params.name as string;

        await prisma.$transaction(async (tx) => {
            const clubs = await tx.club.findMany({
                where: { category: categoryName },
                select: { id: true },
            });
            const clubIds = clubs.map(c => c.id);

            if (clubIds.length > 0) {
                await tx.event.deleteMany({ where: { clubId: { in: clubIds } } });
            }

            // Strip the deleted category tag from school-wide (and any remaining) events
            const taggedEvents = await tx.event.findMany({
                where: { tags: { has: categoryName } },
                select: { id: true, tags: true },
            });
            if (taggedEvents.length > 0) {
                await Promise.all(
                    taggedEvents.map(ev =>
                        tx.event.update({
                            where: { id: ev.id },
                            data: { tags: ev.tags.filter(t => t !== categoryName) },
                        })
                    )
                );
            }

            await tx.club.deleteMany({ where: { category: categoryName } });
            await tx.category.delete({ where: { name: categoryName } });
        });

        clearCache();
        res.json({ message: 'Category deleted' });
    } catch (error: any) {
        if (error?.code === 'P2025') {
            return res.status(404).json({ error: 'Category not found' });
        }
        console.error('Error deleting category:', error);
        res.status(500).json({ error: 'Failed to delete category' });
    }
};

export const updateCategoryColor = async (req: Request, res: Response) => {
    try {
        const categoryName = req.params.name as string;
        const { color } = req.body ?? {};

        if (!color) {
            return res.status(400).json({ error: 'Color is required' });
        }

        if (!isValidCategoryColor(color)) {
            return res.status(400).json({ error: 'Invalid color format. Use a hex color (#RGB/#RRGGBB/#RRGGBBAA) or var(--bcss-...)' });
        }

        const category = await prisma.category.update({
            where: { name: categoryName },
            data: { color: color.trim() }
        });
        clearCache();

        res.json(category);
    } catch (error: any) {
        if (error?.code === 'P2025') {
            return res.status(404).json({ error: 'Category not found' });
        }
        res.status(500).json({ error: 'Failed to update category color' });
    }
};

export const getMetrics = async (req: Request, res: Response) => {
    try {
        const cached = getCache('metrics', 10000);
        if (cached) {
            res.setHeader('X-Cache', 'HIT');
            return res.json(cached);
        }
        const cacheGen = getCacheGeneration();
        const metrics = await prisma.metrics.findFirst({ orderBy: { id: 'asc' } });
        const clubCount = await prisma.club.count();
        const now = new Date();
        const eventCount = await countUpcomingEvents(now);
        const result = {
            pageVisits: metrics?.activeUsers || 0,
            clubCount,
            eventCount,
        };
        setCache('metrics', result, cacheGen);
        res.setHeader('X-Cache', 'MISS');
        res.json(result);
    } catch (error) {
        res.status(500).json({ error: 'Failed to fetch metrics' });
    }
};

export const incrementVisits = async (req: Request, res: Response) => {
    try {
        await prisma.$transaction(async (tx) => {
            const metrics = await tx.metrics.findFirst({ orderBy: { id: 'asc' } });
            if (metrics) {
                await tx.metrics.update({
                    where: { id: metrics.id },
                    data: { activeUsers: { increment: 1 } },
                });
                return;
            }
            try {
                await tx.metrics.upsert({
                    where: { id: DEFAULT_METRICS_ID },
                    update: { activeUsers: { increment: 1 } },
                    create: { id: DEFAULT_METRICS_ID, activeUsers: 1, portalSignups: 0 },
                });
            } catch (err: any) {
                if (err?.code !== 'P2002') throw err;
                await tx.metrics.update({
                    where: { id: DEFAULT_METRICS_ID },
                    data: { activeUsers: { increment: 1 } },
                });
            }
        });
        res.json({ message: 'Visits incremented' });
    } catch (error) {
        res.status(500).json({ error: 'Failed to update metrics' });
    }
};

export const getDashboardData = async (req: Request, res: Response) => {
    try {
        const cached = getCache('dashboard');
        if (cached) {
            res.setHeader('X-Cache', 'HIT');
            res.json(cached);
            return;
        }
        const cacheGen = getCacheGeneration();

        const today = new Date();

        const [metrics, featuredClubs, fallbackClubs, upcomingCandidates, categories] = await Promise.all([
            // 1. Metrics
            Promise.all([
                prisma.metrics.findFirst({ orderBy: { id: 'asc' } }),
                prisma.club.count(),
                countUpcomingEvents(today),
            ]).then(([m, cc, ec]) => ({
                pageVisits: m?.activeUsers || 0,
                clubCount: cc,
                eventCount: ec,
            })),

            // 2. Featured clubs (or first 5 alphabetically if none featured)
            prisma.club.findMany({
                where: { isFeatured: true },
                orderBy: { name: 'asc' },
            }),
            prisma.club.findMany({
                orderBy: { name: 'asc' },
                take: 5,
            }),

            // 3. Upcoming Events (deduplicated by recurring series)
            prisma.event.findMany({
                where: buildUpcomingEventsWhere(today),
                include: { club: true },
                orderBy: { date: 'asc' },
            }),

            // 4. Categories
            prisma.category.findMany({
                orderBy: { name: 'asc' },
            }),
        ]);

        const clubs = featuredClubs.length > 0 ? featuredClubs : fallbackClubs;

        const seenSeries = new Set<string>();
        const events = [];
        for (const ev of upcomingCandidates) {
            if (!isUpcomingEventAt(ev, today)) continue;
            if (!ev.recurring) {
                events.push(ev);
            } else {
                const key = seriesKey(ev);
                if (!seenSeries.has(key)) {
                    seenSeries.add(key);
                    events.push(ev);
                }
            }
            if (events.length >= 10) break;
        }

        const dashboardData = {
            metrics,
            clubs,
            events,
            categories,
        };

        setCache('dashboard', dashboardData, cacheGen);
        res.setHeader('X-Cache', 'MISS');
        res.json(dashboardData);
    } catch (error) {
        console.error('Error fetching dashboard data:', error);
        res.status(500).json({ error: 'Failed to fetch dashboard data' });
    }
};

export const fetchFullBootstrapPayload = async (includeArchived = false) => {
    const now = new Date();
    const archiveCutoff = getArchiveCutoffDate(now);
    const eventWhere = includeArchived ? {} : buildActiveEventsWhere(archiveCutoff);

    const [events, clubs, categories, metricsRecord, clubCount, archivedEventCount] = await Promise.all([
        prisma.event.findMany({ where: eventWhere, include: { club: true }, orderBy: { date: 'asc' } }),
        prisma.club.findMany({ orderBy: { name: 'asc' } }),
        prisma.category.findMany({ orderBy: { name: 'asc' } }),
        prisma.metrics.findFirst({ orderBy: { id: 'asc' } }),
        prisma.club.count(),
        includeArchived ? Promise.resolve(0) : prisma.event.count({ where: buildArchivedEventsWhere(archiveCutoff) }),
    ]);

    // Reuse the already-fetched rows instead of a second query
    const eventCount = countDistinctSeries(
        events.filter(e => isUpcomingEventAt(e, now))
    );

    return {
        events,
        clubs,
        categories,
        metrics: {
            pageVisits: metricsRecord?.activeUsers || 0,
            clubCount,
            eventCount,
            archivedEventCount,
        },
        archiveCutoff: archiveCutoff.toISOString(),
        includeArchived,
        version: Date.now()
    };
};

export const getBootstrapData = async (req: Request, res: Response) => {
    try {
        const includeArchived = req.query.includeArchived === 'true';
        const cacheKey = includeArchived ? 'bootstrap_all' : 'bootstrap_active';
        const cached = getCache(cacheKey);
        if (cached) {
            res.setHeader('X-Cache', 'HIT');
            return res.json(cached);
        }

        const cacheGen = getCacheGeneration();
        const bootstrapData = await fetchFullBootstrapPayload(includeArchived);
        setCache(cacheKey, bootstrapData, cacheGen);
        res.setHeader('X-Cache', 'MISS');
        res.json(bootstrapData);
    } catch (error) {
        console.error('Error fetching bootstrap data:', error);
        res.status(500).json({ error: 'Failed to fetch bootstrap data' });
    }
};

