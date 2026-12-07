// SoloQ desde la API de Riot: las ranked solo/dúo de esta semana de cada jugador y su liga actual.
// Y el scouting de los rivales: con el enlace de op.gg de cada ficha, su liga y lo que juegan en ranked.
//
// Necesita RIOT_API_KEY (la clave de developer.riotgames.com). Para SoloQ, además RIOT_IDS, con el Riot ID de cada uno
// (el nombre es el de config.json; si alguien tiene varias cuentas, una lista):
//   {"Azazel": "Nombre#EUW", "Sergi": ["Cuenta1#EUW", "Cuenta2#EUW"]}
//
// Lo ya leído se guarda en .cache/riot.json (en GitHub se conserva entre ejecuciones), así cada
// actualización solo pide a Riot las partidas nuevas y no se pasa del límite de llamadas.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { CHAMPIONS, normKey } from './champions.mjs';

const REGION = 'https://europe.api.riotgames.com', PLATFORM = 'https://euw1.api.riotgames.com';
const QUEUE = 420; // ranked solo/dúo
const MAX_NEW = 40; // partidas nuevas por cuenta y ejecución (el resto, en la siguiente)
const TIERS = { IRON: 'Hierro', BRONZE: 'Bronce', SILVER: 'Plata', GOLD: 'Oro', PLATINUM: 'Platino', EMERALD: 'Esmeralda',
  DIAMOND: 'Diamante', MASTER: 'Maestro', GRANDMASTER: 'Gran Maestro', CHALLENGER: 'Aspirante' };
const APEX = ['MASTER', 'GRANDMASTER', 'CHALLENGER'];
const DIVS = ['IV', 'III', 'II', 'I'];
const MON_LONG = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

// Nombre de Riot («MonkeyKing») → el de la web («Wukong»)
const SPECIAL = { MonkeyKing: 'Wukong', Nunu: 'Nunu & Willump', Renata: 'Renata Glasc' };
const BY_KEY = new Map(CHAMPIONS.map(c => [normKey(c), c]));
export const champFromRiot = id => SPECIAL[id] || BY_KEY.get(normKey(id)) || id;

export const rankName = r => r ? `${TIERS[r.tier] || r.tier}${APEX.includes(r.tier) ? '' : ' ' + r.div} · ${r.lp} LP` : null;

// Lunes a las 00:00 (hora de España) de la semana de `now`
export function weekStart(now = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'short', timeZoneName: 'shortOffset' })
    .formatToParts(now).map(p => [p.type, p.value]));
  const dow = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(parts.weekday);
  const offset = Number((parts.timeZoneName.match(/[+-]\d+/) || ['0'])[0]);
  const monday = new Date(Date.UTC(+parts.year, +parts.month - 1, +parts.day - dow));
  return new Date(monday.getTime() - offset * 3600e3);
}
export function weekLabel(start) {
  const madrid = d => new Date(d.toLocaleString('en-US', { timeZone: 'Europe/Madrid' }));
  const a = madrid(new Date(start.getTime() + 3600e3)), b = new Date(a.getTime() + 6 * 864e5);
  return a.getMonth() === b.getMonth() ? `Semana del ${a.getDate()} al ${b.getDate()} de ${MON_LONG[b.getMonth()]}`
    : `Semana del ${a.getDate()} de ${MON_LONG[a.getMonth()]} al ${b.getDate()} de ${MON_LONG[b.getMonth()]}`;
}

// Límite de una clave personal: 100 llamadas cada 2 minutos. Se espera un poco entre llamadas y, si Riot pide parar, se para.
function client(key, fetchImpl, wait) {
  const c = { calls: 0 };
  c.get = async url => {
    for (let tries = 0; tries < 4; tries++) {
      if (c.calls++) await wait(1250);
      const res = await fetchImpl(url, { headers: { 'X-Riot-Token': key } });
      if (res.status === 429) { await wait((Number(res.headers.get('retry-after')) || 10) * 1000); continue; }
      if (res.status === 404) return null;
      if (res.status === 401 || res.status === 403) throw new Error('Riot rechaza la clave (¿caducada o mal copiada?)');
      if (!res.ok) throw new Error(`Riot ha respondido ${res.status}`);
      return res.json();
    }
    throw new Error('Riot sigue pidiendo esperar');
  };
  return c;
}
const loadCache = async file => { const c = await readFile(file, 'utf8').then(JSON.parse, () => ({})); c.puuid ||= {}; c.matches ||= {}; return c; };
async function saveCache(file, cache, now) {
  // Se olvidan las partidas de hace más de un mes
  const old = now.getTime() - 35 * 864e5;
  for (const [id, byP] of Object.entries(cache.matches)) if (Object.values(byP).every(m => m.t < old)) delete cache.matches[id];
  await mkdir(new URL('.', file), { recursive: true });
  await writeFile(file, JSON.stringify(cache));
}
// Riot ID («Nombre#TAG») → puuid, con caché. null si no lleva # o Riot no la encuentra.
async function puuidOf(get, cache, riotId) {
  const [gameName, tagLine] = String(riotId).split('#').map(s => s.trim());
  if (!gameName || !tagLine) return null;
  if (cache.puuid[riotId]) return cache.puuid[riotId];
  const acc = await get(`${REGION}/riot/account/v1/accounts/by-riot-id/${encodeURIComponent(gameName)}/${encodeURIComponent(tagLine)}`);
  return acc ? (cache.puuid[riotId] = acc.puuid) : null;
}
const soloOf = entries => { const e = (entries || []).find(x => x.queueType === 'RANKED_SOLO_5x5'); return e ? { tier: e.tier, div: e.rank, lp: e.leaguePoints, w: e.wins, l: e.losses } : null; };
// Lo que se guarda de cada partida (de un jugador)
const gameOf = (match, p) => ({ t: match.info.gameStartTimestamp, champ: champFromRiot(p.championName), win: !!p.win, k: p.kills, d: p.deaths, a: p.assists,
  cs: (p.totalMinionsKilled || 0) + (p.neutralMinionsKilled || 0), min: Math.round(match.info.gameDuration / 6) / 10, vis: p.visionScore, pos: p.teamPosition || '' });
// Las ranked de una cuenta desde `since` (las ya leídas salen de la caché; como mucho `maxNew` nuevas)
async function gamesOf(get, cache, puuid, query, maxNew, watch = null) {
  const ids = await get(`${REGION}/lol/match/v5/matches/by-puuid/${puuid}/ids?queue=${QUEUE}&${query}`) || [];
  const games = [];
  let fresh = 0;
  for (const id of ids) {
    let m = cache.matches[id]?.[puuid];
    if (!m) {
      if (fresh++ >= maxNew) continue;
      const match = await get(`${REGION}/lol/match/v5/matches/${id}`);
      const p = match?.info?.participants?.find(x => x.puuid === puuid);
      if (!p) continue;
      m = gameOf(match, p);
      (cache.matches[id] ||= {})[puuid] = m;
      if (watch) for (const q of match.info.participants) if (q.puuid !== puuid && watch.has(q.puuid)) cache.matches[id][q.puuid] = gameOf(match, q);
    }
    games.push(m);
  }
  return games;
}

export async function riotSoloq({ key, ids, cacheFile, now = new Date(), fetchImpl = fetch, wait = ms => new Promise(r => setTimeout(r, ms)), log = console.log }) {
  const cache = await loadCache(cacheFile);
  const api = client(key, fetchImpl, wait), get = api.get;
  const start = weekStart(now);
  const players = [];
  for (const [name, list] of Object.entries(ids)) {
    const accounts = [].concat(list);
    const out = { name, accounts: [], games: [], rank: null };
    for (const riotId of accounts) {
      if (!String(riotId).includes('#')) { log(`Aviso: el Riot ID de ${name} («${riotId}») no lleva #`); continue; }
      const puuid = await puuidOf(get, cache, riotId);
      if (!puuid) { log(`Aviso: Riot no encuentra la cuenta ${riotId} (${name})`); continue; }
      out.accounts.push(riotId);
      // Liga: la de la cuenta con más nivel
      const solo = soloOf(await get(`${PLATFORM}/lol/league/v4/entries/by-puuid/${puuid}`));
      if (solo) {
        const r = { ...solo, account: riotId };
        const order = t => Object.keys(TIERS).indexOf(t.tier) * 1000 + (4 - DIVS.indexOf(t.div)) * 100 + t.lp;
        if (!out.rank || order(r) > order(out.rank)) out.rank = r;
      }
      out.games.push(...await gamesOf(get, cache, puuid, `startTime=${Math.floor(start / 1000)}&count=100`, MAX_NEW));
    }
    out.games.sort((a, b) => a.t - b.t);
    players.push(out);
  }
  await saveCache(cacheFile, cache, now);
  log(`Riot: ${players.map(p => `${p.name} ${p.games.length}`).join(', ')} partidas esta semana (${api.calls} llamadas).`);
  return { week: weekLabel(start), since: start.toISOString(), players };
}

// Junta lo de Riot con la pestaña «Soloq» del Excel: las partidas y la liga salen de Riot;
// los campeones asignados, el objetivo y las notas, del Excel.
export function mergeSoloq(sheet, riot, config) {
  return {
    week: riot.week, target: sheet.target, source: 'riot',
    players: config.players.map(cp => {
      const s = sheet.players.find(p => normKey(p.name) === normKey(cp.name) || p.role === cp.role) || {};
      const r = riot.players.find(p => normKey(p.name) === normKey(cp.name));
      return {
        name: cp.name, role: cp.role, main: s.main || [], counters: s.counters || [], note: s.note || '',
        games: r ? r.games.map(g => [g.champ, g.win ? 'W' : 'L', g.k, g.d, g.a, g.cs, g.min, null, g.vis]) : [],
        rank: r ? rankName(r.rank) : null, season: r?.rank ? [r.rank.w, r.rank.l] : null,
        accounts: r ? r.accounts : [], linked: !!r,
      };
    }),
  };
}

/* ---------------- Scouting de rivales ---------------- */
const SCOUT_DAYS = 30, SCOUT_GAMES = 20, SCOUT_NEW = 10; // ranked del último mes, las 20 últimas, 10 nuevas por cuenta y ejecución
// Tiempo máximo para partidas nuevas en cada ejecución (la publicación tiene 15 minutos en total). Lo que falte, en la siguiente.
const SCOUT_BUDGET_MS = 6 * 60e3;
const POS = { TOP: 'TOP', JUNGLE: 'JNG', MIDDLE: 'MID', BOTTOM: 'ADC', UTILITY: 'SUP' };

// Riot IDs de un enlace de op.gg: multisearch (?summoners=A#1,B#2) o el de un jugador (/summoners/euw/Nombre-TAG)
export function opggIds(url) {
  try {
    const u = new URL(url);
    if (!/(^|\.)op\.gg$/.test(u.hostname)) return [];
    const list = u.searchParams.get('summoners');
    if (list) return [...new Set(list.split(',').map(s => s.trim()).filter(s => /.#./.test(s)))];
    const m = u.pathname.match(/\/summoners\/[a-z0-9]+\/([^/]+)/i);
    if (m) { const v = decodeURIComponent(m[1]); const i = v.lastIndexOf('-'); return i > 0 ? [`${v.slice(0, i)}#${v.slice(i + 1)}`] : []; }
  } catch { /* no es un enlace */ }
  return [];
}

// Resumen de una cuenta: liga, ranked del último mes, posición en la que más juega y campeones más jugados
function summary(riotId, rank, games) {
  const count = new Map(), pos = new Map();
  for (const g of games) {
    const c = count.get(g.champ) || [g.champ, 0, 0]; c[1]++; if (g.win) c[2]++; count.set(g.champ, c);
    if (POS[g.pos]) pos.set(POS[g.pos], (pos.get(POS[g.pos]) || 0) + 1);
  }
  const top = [...pos].sort((a, b) => b[1] - a[1])[0];
  return {
    id: riotId, rank: rankName(rank), tier: rank?.tier || null, div: rank?.div || null, lp: rank?.lp ?? null,
    season: rank ? [rank.w, rank.l] : null, n: games.length, w: games.filter(g => g.win).length,
    pos: top && top[1] >= games.length / 2 ? top[0] : null,
    champs: [...count.values()].sort((a, b) => b[1] - a[1] || b[2] - a[2]).slice(0, 5),
  };
}

// teams: [{ name, ids: ['Nombre#TAG', …] }]
export async function riotScout({ key, teams, cacheFile, now = new Date(), fetchImpl = fetch, wait = ms => new Promise(r => setTimeout(r, ms)), log = console.log,
  budgetMs = SCOUT_BUDGET_MS, clock = () => Date.now() }) {
  const cache = await loadCache(cacheFile);
  const api = client(key, fetchImpl, wait), get = api.get;
  const since = Math.floor((now.getTime() - SCOUT_DAYS * 864e5) / 1000);
  const t0 = clock();
  // Primero las cuentas de todos (así, al leer una partida, se apuntan también los demás jugadores vigilados que salen en ella)
  const puuids = new Map();
  for (const team of teams) for (const riotId of team.ids) if (!puuids.has(riotId)) puuids.set(riotId, await puuidOf(get, cache, riotId));
  const watch = new Set([...puuids.values()].filter(Boolean));
  const out = [];
  let short = 0;
  for (const team of teams) {
    const players = [];
    for (const riotId of team.ids) {
      const puuid = puuids.get(riotId);
      if (!puuid) { players.push({ id: riotId, missing: true }); continue; }
      const rank = soloOf(await get(`${PLATFORM}/lol/league/v4/entries/by-puuid/${puuid}`));
      const late = clock() - t0 > budgetMs;
      if (late) short++;
      const games = await gamesOf(get, cache, puuid, `startTime=${since}&count=${SCOUT_GAMES}`, late ? 0 : SCOUT_NEW, watch);
      players.push(summary(riotId, rank, games));
    }
    out.push({ name: team.name, players });
  }
  await saveCache(cacheFile, cache, now);
  log(`Riot (rivales): ${out.map(t => `${t.name} ${t.players.filter(p => !p.missing).length}/${t.players.length}`).join(', ')} cuentas (${api.calls} llamadas).`
    + (short ? ` Sin tiempo para partidas nuevas de ${short} cuentas: siguen en la próxima.` : ''));
  return out;
}

// Ficha de un equipo que solo tiene op.gg: cada cuenta en la línea en la que más juega (una por línea; las demás, aparte)
export function riotOnlyTeam(rt) {
  const found = rt.players.filter(p => !p.missing);
  const lanes = {}, extra = [];
  for (const p of [...found].sort((a, b) => b.n - a.n)) {
    if (p.pos && !lanes[p.pos]) lanes[p.pos] = p; else extra.push(p);
  }
  return { elo: averageRank(found), lanes, extra, missing: rt.players.filter(p => p.missing).map(p => p.id) };
}

// Elo medio de las cuentas con liga: «Esmeralda II» (Maestro o más, «Maestro+»)
export function averageRank(list) {
  const scores = list.filter(p => p.tier).map(p => APEX.includes(p.tier) ? 2800 + Math.min(p.lp, 399)
    : Object.keys(TIERS).indexOf(p.tier) * 400 + DIVS.indexOf(p.div) * 100 + Math.min(p.lp, 99));
  if (!scores.length) return null;
  const avg = scores.reduce((a, b) => a + b, 0) / scores.length;
  if (avg >= 2800) return { label: 'Maestro+', n: scores.length };
  const tier = Object.keys(TIERS)[Math.floor(avg / 400)];
  return { label: `${TIERS[tier]} ${DIVS[Math.floor((avg % 400) / 100)]}`, n: scores.length };
}

// Pone cada cuenta en su línea de la ficha: primero por el nombre entre comillas del Excel,
// luego por la posición en la que más juega. Las que no encajan van aparte (no se adivina).
export function attachScout(scout, teams) {
  for (const t of scout) {
    const rt = teams.find(x => x.name === t.name);
    if (!rt) continue;
    const found = rt.players.filter(p => !p.missing);
    const placed = new Set(), byRole = {};
    const place = (p, role, how) => { byRole[role] = { ...p, how }; placed.add(p); };
    for (const p of found) {
      const pl = t.players.find(x => x.ign && normKey(x.ign) === normKey(p.id.split('#')[0]));
      if (pl && !byRole[pl.role]) place(p, pl.role, 'ign');
    }
    for (const p of found) if (!placed.has(p) && p.pos && !byRole[p.pos]) place(p, p.pos, 'pos');
    t.players.forEach(pl => { if (byRole[pl.role]) pl.riot = byRole[pl.role]; });
    t.riot = {
      elo: averageRank(found),
      extra: found.filter(p => !placed.has(p)),
      missing: rt.players.filter(p => p.missing).map(p => p.id),
    };
  }
  return scout;
}
