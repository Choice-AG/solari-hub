// Sirve dist/ en http://localhost:8787 para verla en local:  node scripts/serve.mjs
//
// Incluye un puente de prueba en /puente que hace lo mismo que puente/puente.gs, pero guarda
// en .cache/puente.json en vez de en el Excel. Para usarlo, genera la web con
//   BRIDGE_URL=http://localhost:8787/puente  BRIDGE_TOKEN=<la misma clave que aquí, 32+ caracteres>
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const port = Number(process.env.PORT) || 8787;
const types = { html: 'text/html; charset=utf-8', txt: 'text/plain; charset=utf-8' };
const STORE = new URL('../.cache/puente.json', import.meta.url);
const TABS = {
  'Replays': ['Partida', 'Fecha', 'Rival', 'Tipo', 'Lado', 'Resultado', 'Duración', 'Equipo', 'Jugador', 'Rol', 'Campeón', 'K', 'M', 'A', 'CS', 'Oro', 'Daño', 'Visión'],
  'Desde la web': ['ID', 'Cuándo', 'Quién', 'Tipo', 'Para', 'Fecha', 'Campo', 'Valor'],
};

async function fakeBridge(body) {
  const req = JSON.parse(body);
  const token = process.env.BRIDGE_TOKEN;
  if (!token || token.length < 32 || req.token !== token) throw new Error('Clave del puente incorrecta');
  if (req.action !== 'read' && !TABS[req.tab]) throw new Error('Pestaña no permitida');
  const tabs = await readFile(STORE, 'utf8').then(JSON.parse, () => ({}));
  if (req.action === 'append') {
    const width = TABS[req.tab].length;
    if (!Array.isArray(req.rows) || !req.rows.length || req.rows.length > 60) throw new Error('Filas no válidas');
    tabs[req.tab] ||= [TABS[req.tab]];
    // Como en el Excel: los números se ven con coma decimal y el texto se guarda tal cual
    req.rows.forEach(r => tabs[req.tab].push([...r, ...Array(width).fill('')].slice(0, width).map(v => typeof v === 'number' ? String(v).replace('.', ',') : String(v ?? '').slice(0, 2000))));
  } else if (req.action === 'remove') {
    if (tabs[req.tab]) tabs[req.tab] = tabs[req.tab].filter((r, i) => i === 0 || r[0] !== String(req.id));
  } else if (req.action !== 'read') throw new Error('Acción desconocida');
  await mkdir(new URL('.', STORE), { recursive: true });
  await writeFile(STORE, JSON.stringify(tabs));
  return { tabs };
}

createServer(async (req, res) => {
  const path = new URL(req.url, 'http://x').pathname.replace(/\/$/, '/index.html').replace(/^\/+/, '');
  if (path === 'puente' && req.method === 'POST') {
    let body = '';
    for await (const chunk of req) body += chunk;
    let out;
    try { out = await fakeBridge(body); } catch (e) { out = { error: e.message }; }
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(out));
    return;
  }
  if (path.includes('..')) { res.writeHead(400).end(); return; }
  try {
    const body = await readFile(new URL(`../dist/${path}`, import.meta.url));
    res.writeHead(200, { 'content-type': types[path.split('.').pop()] || 'application/octet-stream' }).end(body);
  } catch { res.writeHead(404).end('No encontrado'); }
}).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}`));
