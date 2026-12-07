// Genera la web: lee el Excel, lo convierte en datos, los cifra con la contraseña del equipo
// y escribe dist/index.html.
//
//   node scripts/build.mjs                    lee el Excel (necesita GOOGLE_SERVICE_ACCOUNT)
//   node scripts/build.mjs --sheet copia.json usa una copia guardada con --save
//   node scripts/build.mjs --save copia.json  además guarda lo leído del Excel (para probar sin conexión)
//
// Variables: SITE_PASSWORD (obligatoria), SHEET_ID y GOOGLE_SERVICE_ACCOUNT (para leer el Excel), LIVE_URL (opcional: si la web publicada ya tiene
// estos mismos datos, avisa a GitHub de que no hace falta volver a publicar).
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { createHash, webcrypto as crypto } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fetchSheet } from './sheets.mjs';
import { parseSheet } from './parse.mjs';

const root = new URL('..', import.meta.url);
const arg = name => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };
const ITERATIONS = 600000;

const config = JSON.parse(await readFile(new URL('config.json', root), 'utf8'));
const password = process.env.SITE_PASSWORD;
if (!password || password.length < 12) {
  console.error('Falta SITE_PASSWORD o es demasiado corta (mínimo 12 caracteres; mejor 4 palabras).');
  process.exit(1);
}

const sheet = arg('--sheet')
  ? JSON.parse(await readFile(arg('--sheet'), 'utf8'))
  : await fetchSheet(process.env.SHEET_ID, process.env.GOOGLE_SERVICE_ACCOUNT);
if (arg('--save')) { await mkdir(dirname(resolve(arg('--save'))), { recursive: true }); await writeFile(arg('--save'), JSON.stringify(sheet)); }

const data = parseSheet(sheet, config);
data.WARNINGS.forEach(w => console.warn('Aviso:', w));
const counts = Object.entries(data).filter(([, v]) => Array.isArray(v)).map(([k, v]) => `${k} ${v.length}`).join(', ');
console.log(`Datos leídos: ${counts}`);
if (!data.SERIES.length) { console.error('No se ha leído ninguna serie del Calendario: no publico una web vacía.'); process.exit(1); }

// Sal fija: así la clave guardada en cada móvil sigue valiendo entre actualizaciones.
const salt = createHash('sha256').update('solari-hub/v1').digest().subarray(0, 16);
const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
const raw = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITERATIONS }, base, 256));
const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt']);
const iv = crypto.getRandomValues(new Uint8Array(12));
const plain = gzipSync(Buffer.from(JSON.stringify(data)));
const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain));
const b64 = u => Buffer.from(u).toString('base64');
const payload = JSON.stringify({ v: 1, iter: ITERATIONS, salt: b64(salt), iv: b64(iv), ct: b64(ct) });

// La página = plantilla + lector de replays + lista de campeones (para nombrar los de las replays)
const champsJs = (await readFile(new URL('scripts/champions.mjs', root), 'utf8')).replace(/^export /gm, '');
const replaysJs = await readFile(new URL('web/replays.js', root), 'utf8');
const template = (await readFile(new URL('web/template.html', root), 'utf8'))
  .replace('/*__CHAMPIONS__*/', () => champsJs).replace('/*__REPLAYS__*/', () => replaysJs);
const html = template.replace('__PAYLOAD__', () => payload);

// Huella de esta versión (sin la hora de lectura): si no cambia, no hace falta publicar.
const { UPDATED, ...stable } = data;
const version = createHash('sha256').update(JSON.stringify(stable)).update(template).update(raw).digest('hex').slice(0, 32);

const dist = new URL('dist/', root);
await mkdir(dist, { recursive: true });
await writeFile(new URL('index.html', dist), html);
await writeFile(new URL('version.txt', dist), version + '\n');
await writeFile(new URL('robots.txt', dist), 'User-agent: *\nDisallow: /\n');
await writeFile(new URL('.nojekyll', dist), ''); // GitHub Pages: servir los archivos tal cual
console.log(`Web generada en dist/ (versión ${version.slice(0, 8)}).`);

let changed = true;
if (process.env.LIVE_URL) {
  try {
    const live = (await (await fetch(new URL('version.txt', process.env.LIVE_URL.replace(/\/?$/, '/')), { cache: 'no-store' })).text()).trim();
    changed = live !== version;
    console.log(changed ? 'Hay cambios respecto a la web publicada.' : 'La web publicada ya tiene estos datos: no hace falta publicar.');
  } catch { console.log('No he podido leer la versión publicada: se publica igualmente.'); }
}
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `changed=${changed}\n`);
