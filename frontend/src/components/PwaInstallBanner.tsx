import { useEffect, useState } from 'react';
import { Download, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
    prompt: () => Promise<void>;
    userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface NavigatorWithPwa extends Navigator {
    standalone?: boolean;
    getInstalledRelatedApps?: () => Promise<Array<{ id?: string; platform?: string; url?: string }>>;
}

const getStoredFlag = (key: string): string | null => {
    try {
        return localStorage.getItem(key);
    } catch {
        return null;
    }
};

const setStoredFlag = (key: string, value: string) => {
    try {
        localStorage.setItem(key, value);
    } catch {
        // Ignore storage errors in restricted browsing modes
    }
};

const removeStoredFlag = (key: string) => {
    try {
        localStorage.removeItem(key);
    } catch {
        // Ignore storage errors in restricted browsing modes
    }
};

export const PwaInstallBanner = () => {
    const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
    const [isVisible, setIsVisible] = useState(false);

    useEffect(() => {
        const checkStandalone = () => {
            const nav = window.navigator as NavigatorWithPwa;
            const isStandalone =
                window.matchMedia('(display-mode: standalone)').matches ||
                window.matchMedia('(display-mode: minimal-ui)').matches ||
                window.matchMedia('(display-mode: fullscreen)').matches ||
                nav.standalone === true ||
                document.referrer.includes('android-app://');
            return isStandalone;
        };

        // 1. If running inside standalone PWA window, never show the banner
        if (checkStandalone()) {
            return;
        }

        // 2. If user already explicitly dismissed the banner, don't show
        if (getStoredFlag('bcss_pwa_dismissed') === 'true') {
            return;
        }

        // 3. Browser-level check for installed apps (supported in modern Chrome / Edge)
        const nav = navigator as NavigatorWithPwa;
        if (typeof nav.getInstalledRelatedApps === 'function') {
            nav.getInstalledRelatedApps()
                .then((relatedApps) => {
                    if (relatedApps && relatedApps.length > 0) {
                        setIsVisible(false);
                    }
                })
                .catch(() => {});
        }

        const promptHandler = (e: Event) => {
            // If already in standalone or user dismissed, ignore
            if (checkStandalone()) return;
            if (getStoredFlag('bcss_pwa_dismissed') === 'true') return;

            // Browser firing beforeinstallprompt is the source of truth that the app
            // is eligible for installation (clears any stale previous install flag)
            removeStoredFlag('bcss_pwa_installed');

            e.preventDefault();
            setDeferredPrompt(e as BeforeInstallPromptEvent);
            setIsVisible(true);
        };

        const installHandler = () => {
            setStoredFlag('bcss_pwa_installed', 'true');
            setIsVisible(false);
            setDeferredPrompt(null);
        };

        window.addEventListener('beforeinstallprompt', promptHandler);
        window.addEventListener('appinstalled', installHandler);

        return () => {
            window.removeEventListener('beforeinstallprompt', promptHandler);
            window.removeEventListener('appinstalled', installHandler);
        };
    }, []);

    const [installing, setInstalling] = useState(false);

    const handleInstallClick = async () => {
        if (!deferredPrompt || installing) {
            if (!deferredPrompt) setIsVisible(false);
            return;
        }
        setInstalling(true);
        try {
            await deferredPrompt.prompt();
            const { outcome } = await deferredPrompt.userChoice;
            if (outcome === 'accepted') {
                setStoredFlag('bcss_pwa_installed', 'true');
            }
        } catch {
            // Prompt unavailable or already consumed
        } finally {
            setDeferredPrompt(null);
            setIsVisible(false);
            setInstalling(false);
        }
    };

    const handleDismiss = () => {
        setStoredFlag('bcss_pwa_dismissed', 'true');
        setIsVisible(false);
    };

    if (!isVisible) return null;

    return (
        <aside className="pwa-banner" aria-label="Install Wildcat Clubs">
            <div className="pwa-banner-logo">
                <img src="/cropped-wildcat-logo.png" alt="Wildcat mascot" />
            </div>
            <div className="pwa-banner-content">
                <div className="pwa-banner-title">
                    Install Wildcat Clubs
                </div>
                <div className="pwa-banner-desc">
                    Fast access right from your home screen.
                </div>
            </div>
            <div className="pwa-banner-actions">
                <button onClick={handleInstallClick} className="pwa-banner-btn-install">
                    <Download size={15} />
                    <span>Install</span>
                </button>
                <button onClick={handleDismiss} className="pwa-banner-btn-dismiss" title="Dismiss" aria-label="Dismiss banner">
                    <X size={17} />
                </button>
            </div>
        </aside>
    );
};
