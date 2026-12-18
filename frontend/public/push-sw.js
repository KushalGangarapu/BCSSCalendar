const sanitizeSameOriginPath = (raw) => {
    if (typeof raw !== 'string') return '/';
    const trimmed = raw.trim();
    if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
        return '/';
    }
    try {
        const parsed = new URL(trimmed, self.location.origin);
        if (parsed.origin !== self.location.origin) return '/';
        return `${parsed.pathname}${parsed.search}${parsed.hash}`;
    } catch {
        return '/';
    }
};

self.addEventListener('push', (event) => {
    let data = {};
    if (event.data) {
        try {
            data = event.data.json();
        } catch {
            data = { title: 'Wildcat Clubs', body: event.data.text() };
        }
    }

    const title = data.title || 'Wildcat Clubs';
    const body = data.body || 'New update on the Burnaby Central calendar.';
    const url = sanitizeSameOriginPath(data.url);

    event.waitUntil(
        self.registration.showNotification(title, {
            body,
            icon: '/pwa-192x192.png',
            badge: '/pwa-192x192.png',
            data: { url },
        })
    );
});

self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const rawPath = (event.notification && event.notification.data && event.notification.data.url) || '/';
    const safePath = sanitizeSameOriginPath(rawPath);
    const targetUrl = new URL(safePath, self.location.origin).href;

    event.waitUntil(
        self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (clientList) => {
            for (const client of clientList) {
                if ('focus' in client) {
                    if ('navigate' in client && client.url !== targetUrl) {
                        await client.navigate(targetUrl).catch(() => {});
                    }
                    return client.focus();
                }
            }
            if (self.clients.openWindow) {
                return self.clients.openWindow(targetUrl);
            }
            return undefined;
        })
    );
});
