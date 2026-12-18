import { broadcastChange } from './syncManager';

interface CacheStore {
    [key: string]: { data: any; timestamp: number };
}

const cache: CacheStore = {};
const DEFAULT_TTL = 30000; // 30 seconds
let cacheGeneration = 0;

export const getCacheGeneration = () => cacheGeneration;

export const getCache = (key: string, ttl = DEFAULT_TTL) => {
    const entry = cache[key];
    if (!entry) return null;
    if (Date.now() - entry.timestamp < ttl) {
        return entry.data;
    }
    delete cache[key];
    return null;
};

export const setCache = (key: string, data: any, expectedGeneration?: number) => {
    if (expectedGeneration !== undefined && expectedGeneration !== cacheGeneration) {
        return;
    }
    cache[key] = { data, timestamp: Date.now() };
};

export const clearCache = (prefix?: string) => {
    cacheGeneration += 1;
    if (!prefix) {
        Object.keys(cache).forEach(k => delete cache[k]);
    } else {
        Object.keys(cache).forEach(k => {
            if (k.startsWith(prefix)) delete cache[k];
        });
    }
    // Instantly notify all connected clients via SSE stream
    broadcastChange(prefix || 'all');
};

// Backwards compatibility helpers
export const getCachedDashboard = (_now?: number) => getCache('dashboard', 15000);
export const setCachedDashboard = (data: any, _now?: number) => setCache('dashboard', data);
export const clearDashboardCache = () => clearCache();
