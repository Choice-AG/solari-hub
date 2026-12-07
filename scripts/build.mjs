// Genera la web: lee el Excel, lo convierte en datos, los cifra con la contraseña del equipo
// y escribe dist/index.html.
//
//   node scripts/build.mjs                    lee el Excel (necesita GOOGLE_SERVICE_ACCOUNT)
//   node scripts/build.mjs --sheet copia.json usa una copia guardada con --save
//   node scripts/build.mjs --save copia.json  además guarda lo leído del Excel (para probar sin conexión)
//
// Variables: SITE_PASSWORD (obligatoria), SHEET_ID y GOOGLE_SERVICE_ACCOUNT (para leer el Excel), BRIDGE_URL y BRIDGE_TOKEN (para guardar desde la web),
// RIOT_API_KEY y RIOT_IDS (opcional: SoloQ y el scouting de rivales desde la API de Riot, ver scripts/riot.mjs), LIVE_URL (opcional: si la web publicada ya tiene
// estos mismos datos, avisa a GitHub de que no hace falta volver a publicar).
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { createHash, webcrypto as crypto } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fetchSheet } from './sheets.mjs';
import { parseSheet } from './parse.mjs';
import { CHAMPIONS, normKey } from './champions.mjs';
import { riotSoloq, mergeSoloq, riotScout, attachScout, riotOnlyTeam } from './riot.mjs';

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
// SoloQ desde Riot (opcional): si hay clave y Riot IDs, las partidas y la liga salen de ahí en vez de la pestaña «Soloq»
if (process.env.RIOT_API_KEY && process.env.RIOT_IDS) {
  try {
    const riot = await riotSoloq({ key: process.env.RIOT_API_KEY, ids: JSON.parse(process.env.RIOT_IDS), cacheFile: new URL('.cache/riot.json', root) });
    data.SOLOQ = mergeSoloq(data.SOLOQ, riot, config);
  } catch (e) { data.WARNINGS.push(`SoloQ de Riot: ${e.message}. Se usa la pestaña «Soloq».`); }
} else console.log('Sin Riot (RIOT_API_KEY y RIOT_IDS): SoloQ sale de la pestaña «Soloq».');
// Scouting desde Riot (opcional): con el enlace de op.gg de cada ficha, la liga y las ranked del último mes de sus jugadores.
// Primero las fichas; después, los equipos que solo tienen op.gg en el Excel (pestaña LKK).
const scoutTeams = [...data.SCOUT, ...data.OPGG].filter(t => t.riotIds.length).map(t => ({ name: t.name, ids: t.riotIds }));
if (process.env.RIOT_API_KEY && scoutTeams.length) {
  try {
    const riot = await riotScout({ key: process.env.RIOT_API_KEY, teams: scoutTeams, cacheFile: new URL('.cache/riot.json', root) });
    attachScout(data.SCOUT, riot);
    data.OPGG.forEach(o => { const rt = riot.find(x => x.name === o.name); if (rt) o.riot = riotOnlyTeam(rt); });
  } catch (e) { data.WARNINGS.push(`Scouting de Riot: ${e.message}. Las fichas salen solo del Excel.`); }
}
// Puente para guardar desde la web (opcional). Va dentro de los datos cifrados: solo lo ve quien tiene la contraseña.
if (process.env.BRIDGE_URL && process.env.BRIDGE_TOKEN) data.BRIDGE = { url: process.env.BRIDGE_URL, token: process.env.BRIDGE_TOKEN };
else console.log('Sin puente (BRIDGE_URL y BRIDGE_TOKEN): la web no podrá guardar en el Excel.');
data.WARNINGS.forEach(w => console.warn('Aviso:', w));
data.TEAM_NAMES.forEach(([from, name]) => console.log(`Mismo equipo: «${from}» → «${name}»`));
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

// La página = plantilla + cambios desde la web + lector de replays + lista de campeones (para nombrar los de las replays)
const champsJs = [await readFile(new URL('scripts/champions.mjs', root), 'utf8'), await readFile(new URL('scripts/teams.mjs', root), 'utf8')]
  .join('\n').replace(/^export /gm, '');
const replaysJs = [await readFile(new URL('web/live.js', root), 'utf8'), await readFile(new URL('web/replays.js', root), 'utf8')].join('\n');
const icons = await championIcons();
console.log(`Iconos de campeones: parche ${icons.v}, ${Object.keys(icons.ids).length} de ${CHAMPIONS.length}.`);
const template = (await readFile(new URL('web/template.html', root), 'utf8'))
  .replace('/*__CHAMPIONS__*/', () => champsJs).replace('/*__REPLAYS__*/', () => replaysJs)
  .replace('/*__ICONS__*/{}', () => JSON.stringify(icons));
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

// Iconos: pide a Riot el último parche y el id de imagen de cada campeón (MonkeyKing = Wukong…).
// Sin conexión usa un parche fijo y saca el id del nombre.
async function championIcons() {
  const ids = {};
  const guess = n => ({ Wukong: 'MonkeyKing', 'Nunu & Willump': 'Nunu', 'Renata Glasc': 'Renata', "Kai'Sa": 'Kaisa', "Cho'Gath": 'Chogath',
    "Vel'Koz": 'Velkoz', "Kha'Zix": 'Khazix', "Bel'Veth": 'Belveth', LeBlanc: 'Leblanc' }[n] || n.replace(/[^A-Za-z]/g, ''));
  try {
    const get = async u => { const r = await fetch(u, { signal: AbortSignal.timeout(15000) }); if (!r.ok) throw new Error(r.status); return r.json(); };
    const v = (await get('https://ddragon.leagueoflegends.com/api/versions.json'))[0];
    const byKey = Object.fromEntries(Object.values((await get(`https://ddragon.leagueoflegends.com/cdn/${v}/data/en_US/champion.json`)).data)
      .flatMap(c => [[normKey(c.name), c.id], [normKey(c.id), c.id]]));
    for (const n of CHAMPIONS) if (byKey[normKey(n)]) ids[n] = byKey[normKey(n)];
    // Para el resumen de las replays: nombre de cada objeto, hechizo y runa (en español) y su icono
    const es = async f => get(`https://ddragon.leagueoflegends.com/cdn/${v}/data/es_ES/${f}.json`);
    const items = Object.fromEntries(Object.entries((await es('item')).data)
      .filter(([, it]) => it.maps?.['11']).map(([id, it]) => [id, it.name]));
    const spells = Object.fromEntries(Object.values((await es('summoner')).data)
      .filter(s => s.modes.includes('CLASSIC')).map(s => [s.key, [s.id, s.name]]));
    const runes = {};
    for (const tree of await es('runesReforged')) {
      runes[tree.id] = [tree.icon, tree.name];
      for (const slot of tree.slots) for (const r of slot.runes) runes[r.id] = [r.icon, r.name];
    }
    return { v, ids, items, spells, runes };
  } catch (e) {
    console.warn('Aviso: no he podido leer los iconos de Riot (' + e.message + '): uso nombres aproximados.');
    for (const n of CHAMPIONS) ids[n] = guess(n);
    return { v: '16.23.1', ids };
  }
}
