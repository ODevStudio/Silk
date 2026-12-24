export async function enableSnapshotReplay(page, query) {
    await page.route('**/scripts/simulator.js', async route => {
        const response = await route.fetch();
        await route.fulfill({ response, body: await response.text() + `
            {
                const sockets = new Map();
                window.WebSocket = class extends window.WebSocket {
                    constructor(...args) {
                        super(...args);
                        sockets.set(this.path, this);
                    }
                };
                window.emitSample = (path, data) => {
                    const socket = sockets.get(path);
                    socket.replay ??= socket.onmessage;
                    socket.onmessage = null;
                    socket.replay(new MessageEvent('message', { data: JSON.stringify(data) }));
                };
            }
        ` });
    });
    await page.goto(new URL('/' + query, page.url()).href);
}
