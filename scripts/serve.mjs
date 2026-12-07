// Sirve dist/ en http://localhost:8787 para verla en local:  node scripts/serve.mjs
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const port = Number(process.env.PORT) || 8787;
const types = { html: 'text/html; charset=utf-8', txt: 'text/plain; charset=utf-8' };
createServer(async (req, res) => {
  const path = new URL(req.url, 'http://x').pathname.replace(/\/$/, '/index.html').replace(/^\/+/, '');
  if (path.includes('..')) { res.writeHead(400).end(); return; }
  try {
    const body = await readFile(new URL(`../dist/${path}`, import.meta.url));
    res.writeHead(200, { 'content-type': types[path.split('.').pop()] || 'application/octet-stream' }).end(body);
  } catch { res.writeHead(404).end('No encontrado'); }
}).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}`));
