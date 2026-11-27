import http from 'node:http';
import flightHandler from './api/flight-weather.mjs';
import { readFile, stat } from 'node:fs/promises';
import { watch } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('./dist/', import.meta.url));
const clients = new Set();
const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.pdf': 'application/pdf', '.ttf': 'font/ttf', '.png': 'image/png' };
const server = http.createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (pathname === '/api/flight-weather') {
      res.status = code => { res.statusCode = code; return res; };
      res.json = value => { res.setHeader('Content-Type', 'application/json'); res.end(req.method === 'HEAD' ? undefined : JSON.stringify(value)); };
      return await flightHandler(req, res);
    }
    if (pathname === '/__events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      res.write(': connected\n\n'); clients.add(res);
      req.on('close', () => clients.delete(res)); return;
    }
    const route = /^\/(flight-weather)\/?$/.test(pathname) ? pathname.replace(/\/$/, '') + '/index.html' : pathname;
    const filename = path.resolve(root, '.' + (route === '/' ? '/flight-weather/index.html' : route));
    if (!filename.startsWith(root) || !(await stat(filename)).isFile()) throw new Error('not found');
    let data = await readFile(filename);
    if (filename.endsWith('.html')) data = Buffer.from(data.toString().replace('</body>', '<script>new EventSource("/__events").onmessage=()=>location.reload();</script></body>'));
    res.writeHead(200, { 'Content-Type': mime[path.extname(filename)] || 'application/octet-stream', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found'); }
});
let reload;
const watcher = watch(root, { recursive: true }, () => {
  clearTimeout(reload); reload = setTimeout(() => clients.forEach(client => client.write('data: reload\n\n')), 150);
});
let port = Number(process.env.PORT || 3000);
server.on('error', error => {
  if (error.code === 'EADDRINUSE' && port < 3010) server.listen(++port, '127.0.0.1');
  else { console.error(error); process.exit(1); }
});
server.listen(port, '127.0.0.1');
server.on('listening', () => console.log(`Portfolio preview: http://localhost:${port}\nLocal only. Press Ctrl+C to stop.`));
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => { watcher.close(); clients.forEach(client => client.end()); server.close(() => process.exit(0)); });
