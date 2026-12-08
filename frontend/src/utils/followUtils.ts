export const FOLLOWED_CLUBS_KEY = 'bcss_followed_clubs';
export const FOLLOWED_CHANGED_EVENT = 'bcss:followed-changed';

export const getFollowedClubIds = (): string[] => {
    try {
        const raw = localStorage.getItem(FOLLOWED_CLUBS_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return Array.from(new Set(parsed.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)));
    } catch {
        return [];
    }
};

export const saveFollowedClubIds = (ids: string[]): string[] => {
    const clean = Array.from(new Set(ids.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)));
    try {
        localStorage.setItem(FOLLOWED_CLUBS_KEY, JSON.stringify(clean));
    } catch {
        // Ignore storage quota or private browsing errors
    }
    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(FOLLOWED_CHANGED_EVENT, { detail: clean }));
    }
    return clean;
};

export const parseFollowParam = (search: string): string[] | null => {
    const params = new URLSearchParams(search);
    if (!params.has('follow')) return null;
    const raw = params.get('follow') || '';
    const ids = raw
        .split(',')
        .map((part) => part.trim())
        .filter((part) => part.length > 0);
    return Array.from(new Set(ids));
};

export const mergeFollowedClubIds = (
    existing: string[],
    incoming: string[],
    validClubIds?: Set<string>
): { merged: string[]; addedCount: number; validIncomingCount: number } => {
    const filteredIncoming = validClubIds
        ? incoming.filter((id) => validClubIds.has(id))
        : incoming;
    const existingSet = new Set(existing);
    let addedCount = 0;
    const next = [...existing];
    for (const id of filteredIncoming) {
        if (!existingSet.has(id)) {
            existingSet.add(id);
            next.push(id);
            addedCount += 1;
        }
    }
    return {
        merged: next,
        addedCount,
        validIncomingCount: filteredIncoming.length,
    };
};

export const subscribeFollowedClubsChange = (listener: () => void): (() => void) => {
    if (typeof window === 'undefined') return () => {};
    const onStorage = (e: StorageEvent) => {
        if (e.key === FOLLOWED_CLUBS_KEY || e.key === null) {
            listener();
        }
    };
    window.addEventListener(FOLLOWED_CHANGED_EVENT, listener);
    window.addEventListener('storage', onStorage);
    return () => {
        window.removeEventListener(FOLLOWED_CHANGED_EVENT, listener);
        window.removeEventListener('storage', onStorage);
    };
};

export const buildFollowShareUrl = (ids: string[], origin?: string): string => {
    const base = origin || (typeof window !== 'undefined' ? window.location.origin : '');
    const clean = Array.from(new Set(ids.filter((id) => typeof id === 'string' && id.trim().length > 0)));
    if (clean.length === 0) return `${base}/`;
    return `${base}/?follow=${encodeURIComponent(clean.join(','))}`;
};
