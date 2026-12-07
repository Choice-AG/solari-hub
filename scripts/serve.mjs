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
// Las cabeceras se leen de puente/puente.gs, para que el puente de prueba no se quede atrás
const gs = await readFile(new URL('../puente/puente.gs', import.meta.url), 'utf8');
const constant = name => new Function(`${gs.match(new RegExp(`^const ${name} = [\\s\\S]*?;\\r?$`, 'm'))[0]} return ${name};`)();
const TABS = constant('TABS'), ID_COL = constant('ID_COL'), THOUSANDS = constant('THOUSANDS'), VERSION = constant('VERSION');
// Como en el Excel: miles con punto en esas columnas y coma decimal en el resto
const shown = (v, col) => typeof v !== 'number' ? String(v ?? '').slice(0, 2000)
  : THOUSANDS.includes(col) ? String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, '.') : String(v).replace('.', ',');

async function fakeBridge(body) {
  const req = JSON.parse(body);
  const token = process.env.BRIDGE_TOKEN;
  if (!token || token.length < 32 || req.token !== token) throw new Error('Clave del puente incorrecta');
  if (req.action !== 'read' && !TABS[req.tab]) throw new Error('Pestaña no permitida');
  const tabs = await readFile(STORE, 'utf8').then(JSON.parse, () => ({}));
  if (req.action === 'append') {
    const width = TABS[req.tab].length;
    if (!Array.isArray(req.rows) || !req.rows.length || req.rows.length > 60) throw new Error('Filas no válidas');
    const head = TABS[req.tab], idAt = head.indexOf(ID_COL[req.tab]);
    tabs[req.tab] ||= [head];
    if (head.some((h, i) => tabs[req.tab][0][i] !== h)) throw new Error(`La pestaña «${req.tab}» tiene otras columnas: hay que ponerle la cabecera nueva`);
    const rows = req.rows.map(r => { if (!Array.isArray(r) || r.length > width) throw new Error('Fila no válida'); return [...r, ...Array(width - r.length).fill('')]; });
    if ((req.tab === 'Replays' ? rows.slice(0, 1) : rows).some(r => !String(r[idAt]))) throw new Error('Falta el identificador');
    rows.forEach(r => tabs[req.tab].push(r.map((v, j) => shown(v, head[j]))));
  } else if (req.action === 'remove') {
    // Las filas con ese código y, en «Replays», las de jugadores que van debajo (sin código propio)
    const at = tabs[req.tab]?.[0].indexOf(ID_COL[req.tab]) ?? -1;
    let inside = false;
    if (at >= 0) tabs[req.tab] = tabs[req.tab].filter((r, i) => {
      if (i === 0) return true;
      if (r[at]) inside = r[at] === String(req.id);
      else if (req.tab !== 'Replays') inside = false;
      return !inside;
    });
  } else if (req.action !== 'read') throw new Error('Acción desconocida');
  await mkdir(new URL('.', STORE), { recursive: true });
  await writeFile(STORE, JSON.stringify(tabs));
  return { version: VERSION, tabs };
}

createServer(async (req, res) => {
  const path = new URL(req.url, 'http://x').pathname.replace(/\/$/, '/index.html').replace(/^\/+/, '');
  if (path === 'puente' && req.method === 'POST') {
    let body = '';
    for await (const chunk of req) body += chunk;
    let out;
    try { out = await fakeBridge(body); } catch (e) { out = { version: VERSION, error: e.message }; }
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(out));
    return;
  }
  if (path.includes('..')) { res.writeHead(400).end(); return; }
  try {
    const body = await readFile(new URL(`../dist/${path}`, import.meta.url));
    res.writeHead(200, { 'content-type': types[path.split('.').pop()] || 'application/octet-stream' }).end(body);
  } catch { res.writeHead(404).end('No encontrado'); }
}).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}`));
