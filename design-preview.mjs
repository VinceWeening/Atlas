import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = fileURLToPath(new URL('./web/dist/', import.meta.url));
const source = process.env.ATLAS_SOURCE_URL || 'http://127.0.0.1:8790';
http.createServer(async (req, res) => {
  try {
    if (req.method !== 'GET') { res.writeHead(405); res.end(); return; }
    const u = new URL(req.url, 'http://localhost');
    if (u.pathname.startsWith('/api/')) {
      if (u.pathname !== '/api/garmin') { res.writeHead(404); res.end(); return; }
      const r = await fetch(new URL('/api/garmin', source), { signal: AbortSignal.timeout(8000) });
      res.writeHead(r.status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(await r.text()); return;
    }
    const file = path.resolve(root, '.' + decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname));
    if (!file.startsWith(path.resolve(root) + path.sep)) { res.writeHead(403); res.end(); return; }
    const data = await readFile(file);
    const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
    res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' }); res.end(data);
  } catch { res.writeHead(502); res.end(); }
}).listen(8798, '127.0.0.1', () => console.log('Atlas design: http://127.0.0.1:8798/?variant=A'));

