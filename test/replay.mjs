// Lee una o varias replays (.rofl) con el mismo código que la web y muestra las filas para el Excel.
//   node test/replay.mjs "C:\...\League of Legends\Replays\EUW1-123.rofl"
//   node test/replay.mjs --json partida.rofl      las filas en JSON (para pegarlas con otra herramienta)
import { readFile, stat } from 'node:fs/promises';
import { basename } from 'node:path';

const root = new URL('..', import.meta.url);
const champsJs = (await readFile(new URL('scripts/champions.mjs', root), 'utf8')).replace(/^export /gm, '');
const replaysJs = await readFile(new URL('web/replays.js', root), 'utf8');
// De web/live.js solo hacen falta las constantes del principio (cabecera, nombres de objetos, runas…)
const liveJs = await readFile(new URL('web/live.js', root), 'utf8');
const liveHead = liveJs.slice(liveJs.indexOf('const WEB_TAB'), liveJs.indexOf('const BRIDGE'));

// Nombres de objetos, hechizos y runas, como en scripts/build.mjs (sin conexión salen los números)
async function icons() {
  try {
    const get = async u => (await fetch(u, { signal: AbortSignal.timeout(15000) })).json();
    const v = (await get('https://ddragon.leagueoflegends.com/api/versions.json'))[0];
    const es = f => get(`https://ddragon.leagueoflegends.com/cdn/${v}/data/es_ES/${f}.json`);
    const items = Object.fromEntries(Object.entries((await es('item')).data).filter(([, it]) => it.maps?.['11']).map(([id, it]) => [id, it.name]));
    const spells = Object.fromEntries(Object.values((await es('summoner')).data).filter(s => s.modes.includes('CLASSIC')).map(s => [s.key, [s.id, s.name]]));
    const runes = {};
    for (const tree of await es('runesReforged')) { runes[tree.id] = [tree.icon, tree.name]; for (const slot of tree.slots) for (const r of slot.runes) runes[r.id] = [r.icon, r.name]; }
    return { v, ids: {}, items, spells, runes };
  } catch { return { v: '16.23.1', ids: {} }; }
}

const stub = `
  const norm = s => String(s).toLowerCase().normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').replace(/[^a-z0-9]/g, '');
  const isoOf = d => \`\${d.getFullYear()}-\${String(d.getMonth() + 1).padStart(2, '0')}-\${String(d.getDate()).padStart(2, '0')}\`;
  const TEAM = 'Solari eSports', SERIES = [], EVENTS = [], REPLAYS = [], state = {}, D = {};
  const PLAYERS = JSON.parse(process.env.PLAYERS), KARKUP = { players: [] }, ICONS = JSON.parse(process.env.ICONS);
  const document = { addEventListener() {} };`;
const run = new Function('File', 'process', `${champsJs}\nconst champName = champ;\n${stub}\n${liveHead}\n${replaysJs}\nreturn { readReplay, replayRows, replayValues, sideOf, mmss, REPLAY_HEADER };`);
process.env.PLAYERS = JSON.stringify(JSON.parse(await readFile(new URL('config.json', root), 'utf8')).players);
process.env.ICONS = JSON.stringify(await icons());
const R = run(File, process);
const json = process.argv.includes('--json');
for (const path of process.argv.slice(2).filter(a => a !== '--json')) {
  const f = new File([await readFile(path)], basename(path), { lastModified: (await stat(path)).mtimeMs });
  const g = await R.readReplay(f);
  if (json) { console.log(JSON.stringify({ header: R.REPLAY_HEADER, rows: R.replayValues(g) })); continue; }
  console.log(`${g.id} · ${g.date} · ${R.mmss(g.min)} · nuestro lado: ${g.us === '100' ? 'azul' : 'rojo'} · ${R.sideOf(g, true)[0]?.win ? 'victoria' : 'derrota'}`);
  console.log(R.replayRows(g));
}
