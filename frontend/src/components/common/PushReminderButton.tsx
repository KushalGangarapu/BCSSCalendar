import { useState, useEffect, useRef } from 'react';
import { Bell, BellOff, Check } from 'lucide-react';
import { useToast } from '../../hooks/useToast';
import {
    isPushSupported,
    fetchPushConfig,
    getExistingPushSubscription,
    subscribeBrowserPush,
    unsubscribeBrowserPush,
    syncPushPreferences,
    getSavedPushPreferences,
    savePushPreferencesLocally,
} from '../../utils/pushUtils';
import { getFollowedClubIds } from '../../utils/followUtils';

export const PushReminderButton = () => {
    const apiUrl = import.meta.env.VITE_API_URL;
    const { toast } = useToast();

    const [available, setAvailable] = useState(false);
    const [publicKey, setPublicKey] = useState<string | null>(null);
    const [subscribed, setSubscribed] = useState(false);
    const [busy, setBusy] = useState(false);
    const [menuOpen, setMenuOpen] = useState(false);
    const [menuOffsetX, setMenuOffsetX] = useState<number>(0);
    const [prefs, setPrefs] = useState(() => getSavedPushPreferences());
    const containerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!apiUrl || !isPushSupported()) return;
        let active = true;
        Promise.all([fetchPushConfig(apiUrl), getExistingPushSubscription()])
            .then(([cfg, existingSub]) => {
                if (!active) return;
                if (cfg.enabled && cfg.publicKey) {
                    setAvailable(true);
                    setPublicKey(cfg.publicKey);
                    setSubscribed(Boolean(existingSub));
                }
            })
            .catch(() => {});
        return () => {
            active = false;
        };
    }, [apiUrl]);

    useEffect(() => {
        if (!menuOpen) return;
        const onOutside = (e: MouseEvent | TouchEvent) => {
            if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
                setMenuOpen(false);
            }
        };
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setMenuOpen(false);
        };
        document.addEventListener('mousedown', onOutside);
        document.addEventListener('touchstart', onOutside);
        document.addEventListener('keydown', onKeyDown);
        return () => {
            document.removeEventListener('mousedown', onOutside);
            document.removeEventListener('touchstart', onOutside);
            document.removeEventListener('keydown', onKeyDown);
        };
    }, [menuOpen]);

    if (!available || !publicKey || !apiUrl) return null;

    const handleEnable = async () => {
        setBusy(true);
        try {
            await subscribeBrowserPush(apiUrl, publicKey, {
                followedClubs: getFollowedClubIds(),
                notifyHolidays: prefs.notifyHolidays,
                notifyClubs: prefs.notifyClubs,
            });
            setSubscribed(true);
            toast('Push reminders enabled!');
        } catch (err: unknown) {
            toast(err instanceof Error ? err.message : 'Unable to enable reminders', 'error');
        } finally {
            setBusy(false);
        }
    };

    const handleDisable = async () => {
        setBusy(true);
        try {
            await unsubscribeBrowserPush(apiUrl);
            setSubscribed(false);
            setMenuOpen(false);
            toast('Push reminders turned off');
        } catch {
            toast('Failed to turn off reminders', 'error');
        } finally {
            setBusy(false);
        }
    };

    const togglePref = async (key: 'notifyClubs' | 'notifyHolidays') => {
        if (busy) return;
        const prev = prefs;
        const next = { ...prefs, [key]: !prefs[key] };
        setPrefs(next);
        savePushPreferencesLocally(next);
        if (subscribed) {
            setBusy(true);
            try {
                const existing = await getExistingPushSubscription();
                if (!existing) {
                    setSubscribed(false);
                    setMenuOpen(false);
                    setPrefs(prev);
                    savePushPreferencesLocally(prev);
                    toast('Push subscription expired or was disabled in browser settings', 'error');
                    return;
                }
                const ok = await syncPushPreferences(apiUrl, next);
                if (ok) {
                    toast('Reminder preferences updated');
                } else {
                    setPrefs(prev);
                    savePushPreferencesLocally(prev);
                    toast('Failed to update reminder preferences', 'error');
                }
            } finally {
                setBusy(false);
            }
        }
    };

    const toggleMenu = () => {
        setMenuOpen(o => {
            const nextOpen = !o;
            if (nextOpen && containerRef.current) {
                const rect = containerRef.current.getBoundingClientRect();
                const menuWidth = Math.min(250, window.innerWidth - 32);
                const idealLeft = rect.right - menuWidth;
                const clampedLeft = Math.max(16, Math.min(idealLeft, window.innerWidth - menuWidth - 16));
                setMenuOffsetX(clampedLeft - rect.left);
            }
            return nextOpen;
        });
    };

    return (
        <div ref={containerRef} style={{ position: 'relative' }}>
            <button
                type="button"
                disabled={busy}
                aria-expanded={subscribed ? menuOpen : undefined}
                aria-haspopup={subscribed ? 'true' : undefined}
                onClick={() => (subscribed ? toggleMenu() : handleEnable())}
                className={`pill ${subscribed ? 'pill-red' : 'pill-dark'}`}
                style={{
                    cursor: busy ? 'wait' : 'pointer',
                    padding: '6px 14px',
                    fontSize: '0.76rem',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                }}
                title={subscribed ? 'Manage PWA push reminders' : 'Enable PWA push reminders'}
            >
                {subscribed ? <Bell size={14} /> : <BellOff size={14} />}
                {subscribed ? 'Reminders On' : 'Get Reminders'}
            </button>

            {menuOpen && subscribed && (
                <div
                    style={{
                        position: 'absolute',
                        top: 'calc(100% + 8px)',
                        left: `${menuOffsetX}px`,
                        width: '250px',
                        maxWidth: 'calc(100vw - 32px)',
                        background: '#FFFFFF',
                        border: '1px solid var(--border-strong)',
                        borderRadius: 'var(--radius-md)',
                        boxShadow: 'var(--shadow-lg)',
                        padding: '14px',
                        zIndex: 120,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '10px',
                    }}
                >
                    <div style={{ fontSize: '0.75rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)' }}>
                        Push Reminder Alerts
                    </div>
                    <button
                        type="button"
                        disabled={busy}
                        aria-pressed={prefs.notifyClubs}
                        onClick={() => togglePref('notifyClubs')}
                        style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            padding: '8px 10px',
                            borderRadius: '8px',
                            border: '1px solid var(--border)',
                            background: prefs.notifyClubs ? 'var(--bcss-red-soft)' : 'var(--bg-secondary)',
                            color: 'var(--text-main)',
                            fontSize: '0.82rem',
                            fontWeight: 700,
                            cursor: 'pointer',
                        }}
                    >
                        <span>Followed Clubs</span>
                        {prefs.notifyClubs && <Check size={15} style={{ color: 'var(--bcss-red)' }} />}
                    </button>
                    <button
                        type="button"
                        disabled={busy}
                        aria-pressed={prefs.notifyHolidays}
                        onClick={() => togglePref('notifyHolidays')}
                        style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            padding: '8px 10px',
                            borderRadius: '8px',
                            border: '1px solid var(--border)',
                            background: prefs.notifyHolidays ? 'var(--bcss-red-soft)' : 'var(--bg-secondary)',
                            color: 'var(--text-main)',
                            fontSize: '0.82rem',
                            fontWeight: 700,
                            cursor: 'pointer',
                        }}
                    >
                        <span>No School / Observed Days</span>
                        {prefs.notifyHolidays && <Check size={15} style={{ color: 'var(--bcss-red)' }} />}
                    </button>
                    <button
                        type="button"
                        disabled={busy}
                        onClick={handleDisable}
                        className="btn btn-outline"
                        style={{ padding: '7px 12px', fontSize: '0.8rem', marginTop: '2px' }}
                    >
                        Turn Off Reminders
                    </button>
                </div>
            )}
        </div>
    );
};
