import { getFollowedClubIds } from './followUtils';

export interface PushPreferences {
    followedClubs: string[];
    notifyHolidays: boolean;
    notifyClubs: boolean;
}

export interface PushConfigResponse {
    enabled: boolean;
    publicKey: string | null;
}

const PUSH_PREFS_KEY = 'bcss_push_prefs_v1';

export const getSavedPushPreferences = (): { notifyHolidays: boolean; notifyClubs: boolean } => {
    try {
        const raw = localStorage.getItem(PUSH_PREFS_KEY);
        if (!raw) return { notifyHolidays: true, notifyClubs: true };
        const parsed = JSON.parse(raw);
        return {
            notifyHolidays: typeof parsed?.notifyHolidays === 'boolean' ? parsed.notifyHolidays : true,
            notifyClubs: typeof parsed?.notifyClubs === 'boolean' ? parsed.notifyClubs : true,
        };
    } catch {
        return { notifyHolidays: true, notifyClubs: true };
    }
};

export const savePushPreferencesLocally = (prefs: { notifyHolidays: boolean; notifyClubs: boolean }) => {
    try {
        localStorage.setItem(PUSH_PREFS_KEY, JSON.stringify(prefs));
    } catch {
        // Ignore storage errors
    }
};

export const isPushSupported = (): boolean => {
    return (
        typeof window !== 'undefined' &&
        'Notification' in window &&
        'serviceWorker' in navigator &&
        'PushManager' in window
    );
};

export const urlBase64ToUint8Array = (base64String: string): Uint8Array => {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const rawData = window.atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; i += 1) {
        outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
};

export const fetchPushConfig = async (apiUrl: string): Promise<PushConfigResponse> => {
    if (!apiUrl) return { enabled: false, publicKey: null };
    try {
        const res = await fetch(`${apiUrl}/api/push/vapid-public-key`);
        if (!res.ok) return { enabled: false, publicKey: null };
        const data = await res.json();
        return {
            enabled: Boolean(data?.enabled && data?.publicKey),
            publicKey: typeof data?.publicKey === 'string' ? data.publicKey : null,
        };
    } catch {
        return { enabled: false, publicKey: null };
    }
};

export const getExistingPushSubscription = async (): Promise<PushSubscription | null> => {
    if (!isPushSupported()) return null;
    try {
        const reg = await navigator.serviceWorker.getRegistration();
        if (!reg) return null;
        return await reg.pushManager.getSubscription();
    } catch {
        return null;
    }
};

export const subscribeBrowserPush = async (
    apiUrl: string,
    publicKey: string,
    prefs: PushPreferences
): Promise<PushSubscription> => {
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
        throw new Error('Notification permission was denied');
    }

    const reg = await Promise.race<ServiceWorkerRegistration>([
        navigator.serviceWorker.ready,
        new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('Service worker is not ready yet. Please reload and try again.')), 10000)
        ),
    ]);
    const keyBytes = urlBase64ToUint8Array(publicKey);
    const subscription = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: keyBytes.buffer as ArrayBuffer,
    });

    const json = subscription.toJSON();
    try {
        const res = await fetch(`${apiUrl}/api/push/subscribe`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                endpoint: subscription.endpoint,
                keys: json.keys,
                followedClubs: prefs.followedClubs,
                notifyHolidays: prefs.notifyHolidays,
                notifyClubs: prefs.notifyClubs,
            }),
        });

        if (!res.ok) {
            const data = await res.json().catch(() => ({}));
            throw new Error(data.error || 'Failed to register push subscription');
        }
    } catch (err) {
        await subscription.unsubscribe().catch(() => {});
        throw err;
    }

    savePushPreferencesLocally({
        notifyHolidays: prefs.notifyHolidays,
        notifyClubs: prefs.notifyClubs,
    });

    return subscription;
};

export const syncPushPreferences = async (
    apiUrl: string,
    prefs: Partial<PushPreferences>
): Promise<boolean> => {
    if (!apiUrl) return true;
    const existing = await getExistingPushSubscription();
    if (!existing) return true;

    try {
        const res = await fetch(`${apiUrl}/api/push/preferences`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                endpoint: existing.endpoint,
                ...prefs,
            }),
        });
        if (res.ok) return true;
        if (res.status === 404) {
            const json = existing.toJSON();
            const savedPrefs = getSavedPushPreferences();
            const reSub = await fetch(`${apiUrl}/api/push/subscribe`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    endpoint: existing.endpoint,
                    keys: json.keys,
                    followedClubs: prefs.followedClubs ?? getFollowedClubIds(),
                    notifyHolidays: prefs.notifyHolidays ?? savedPrefs.notifyHolidays,
                    notifyClubs: prefs.notifyClubs ?? savedPrefs.notifyClubs,
                }),
            });
            return reSub.ok;
        }
        return false;
    } catch {
        return false;
    }
};

export const unsubscribeBrowserPush = async (apiUrl: string): Promise<void> => {
    const existing = await getExistingPushSubscription();
    if (!existing) return;

    if (apiUrl) {
        await fetch(`${apiUrl}/api/push/unsubscribe`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ endpoint: existing.endpoint }),
        }).catch(() => {});
    }

    await existing.unsubscribe().catch(() => {});
};
