import { Response } from 'express';

const MAX_SSE_CLIENTS = 1000;
const clients = new Map<Response, ReturnType<typeof setInterval>>();

export const handleSyncStream = (res: Response) => {
    if (clients.size >= MAX_SSE_CLIENTS) {
        res.status(503).json({ error: 'Live sync stream is at capacity, please retry shortly' });
        return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    // Keep-alive heartbeat every 20 seconds
    const intervalId = setInterval(() => {
        if (res.writableEnded || res.destroyed) {
            clearInterval(intervalId);
            clients.delete(res);
            return;
        }
        try {
            res.write(`: heartbeat\n\n`);
        } catch {
            clearInterval(intervalId);
            clients.delete(res);
        }
    }, 20000);

    clients.set(res, intervalId);

    // Initial connection handshake
    try {
        res.write(`data: ${JSON.stringify({ type: 'CONNECTED', timestamp: Date.now() })}\n\n`);
    } catch {
        clearInterval(intervalId);
        clients.delete(res);
        return;
    }

    res.on('close', () => {
        clearInterval(intervalId);
        clients.delete(res);
    });
};

export const broadcastChange = (resource: string = 'all', data?: any) => {
    const payload = JSON.stringify({ type: 'MUTATION', resource, data, timestamp: Date.now() });
    for (const [client, intervalId] of clients.entries()) {
        if (client.writableEnded || client.destroyed) {
            clearInterval(intervalId);
            clients.delete(client);
            continue;
        }
        try {
            client.write(`data: ${payload}\n\n`);
        } catch {
            clearInterval(intervalId);
            clients.delete(client);
        }
    }
};
