import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';

const port = Number(process.argv[2] ?? 49371);
const root = new URL('../', import.meta.url);
const mime = {
    '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html',
    '.csv': 'text/csv', '.svg': 'image/svg+xml', '.png': 'image/png',
    '.woff2': 'font/woff2', '.json': 'application/json', '.ttf': 'font/ttf',
    '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff': 'font/woff'
};

const server = createServer(async (req, res) => {
    res.setHeader('Content-Security-Policy', "default-src 'self'; connect-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-src 'none'; form-action 'none'; base-uri 'none'");
    res.setHeader('Cache-Control', 'no-store');
    try {
        if (req.headers.host !== '127.0.0.1:' + server.address().port || req.method !== 'GET') throw Error();
        const path = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
        const file = path === '/' ? 'index.html' : path.slice(1);
        const type = mime[extname(file)];
        if (!type || /[:\\%?#]|\.\./.test(file)) throw Error();
        if (!file.startsWith('src/') && !['index.html', 'scripts/simulator.js', 'skin-manifest.json'].includes(file)) throw Error();
        let data = await readFile(new URL(file, root));
        if (file === 'index.html') {
            data = data.toString().replace('<head>', '<head><script src="scripts/simulator.js"></script>');
        }
        res.writeHead(200, { 'Content-Type': type }).end(data);
    } catch {
        res.writeHead(404).end();
    }
});
server.listen(port, '127.0.0.1', () => console.log('Silk simulator http://127.0.0.1:' + server.address().port));
