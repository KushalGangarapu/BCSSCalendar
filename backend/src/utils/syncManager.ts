import { Response } from 'express';

const clients = new Map<Response, ReturnType<typeof setInterval>>();

export const handleSyncStream = (res: Response) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    // Keep-alive heartbeat every 20 seconds
    const intervalId = setInterval(() => {
        try {
            res.write(`: heartbeat\n\n`);
        } catch {
            clearInterval(intervalId);
            clients.delete(res);
        }
    }, 20000);

    clients.set(res, intervalId);

    // Initial connection handshake
    res.write(`data: ${JSON.stringify({ type: 'CONNECTED', timestamp: Date.now() })}\n\n`);

    res.on('close', () => {
        clearInterval(intervalId);
        clients.delete(res);
    });
};

export const broadcastChange = (resource: string = 'all', data?: any) => {
    const payload = JSON.stringify({ type: 'MUTATION', resource, data, timestamp: Date.now() });
    for (const [client, intervalId] of clients.entries()) {
        try {
            client.write(`data: ${payload}\n\n`);
        } catch {
            clearInterval(intervalId);
            clients.delete(client);
        }
    }
};
