// SoloQ desde la API de Riot: las ranked solo/dúo de esta semana de cada jugador y su liga actual.
//
// Necesita RIOT_API_KEY (la clave de developer.riotgames.com) y RIOT_IDS, con el Riot ID de cada uno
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
const MON_LONG = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

// Nombre de Riot («MonkeyKing») → el de la web («Wukong»)
const SPECIAL = { MonkeyKing: 'Wukong', Nunu: 'Nunu & Willump', Renata: 'Renata Glasc' };
const BY_KEY = new Map(CHAMPIONS.map(c => [normKey(c), c]));
export const champFromRiot = id => SPECIAL[id] || BY_KEY.get(normKey(id)) || id;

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

export async function riotSoloq({ key, ids, cacheFile, now = new Date(), fetchImpl = fetch, wait = ms => new Promise(r => setTimeout(r, ms)), log = console.log }) {
  const cache = await readFile(cacheFile, 'utf8').then(JSON.parse, () => ({}));
  cache.puuid ||= {}; cache.matches ||= {};
  let calls = 0;
  // Límite de una clave personal: 100 llamadas cada 2 minutos. Se espera un poco entre llamadas y, si Riot pide parar, se para.
  async function get(url) {
    for (let tries = 0; tries < 4; tries++) {
      if (calls++) await wait(1250);
      const res = await fetchImpl(url, { headers: { 'X-Riot-Token': key } });
      if (res.status === 429) { await wait((Number(res.headers.get('retry-after')) || 10) * 1000); continue; }
      if (res.status === 404) return null;
      if (res.status === 401 || res.status === 403) throw new Error('Riot rechaza la clave (¿caducada o mal copiada?)');
      if (!res.ok) throw new Error(`Riot ha respondido ${res.status}`);
      return res.json();
    }
    throw new Error('Riot sigue pidiendo esperar');
  }

  const start = weekStart(now);
  const players = [];
  for (const [name, list] of Object.entries(ids)) {
    const accounts = [].concat(list);
    const out = { name, accounts: [], games: [], rank: null };
    for (const riotId of accounts) {
      const [gameName, tagLine] = String(riotId).split('#').map(s => s.trim());
      if (!gameName || !tagLine) { log(`Aviso: el Riot ID de ${name} («${riotId}») no lleva #`); continue; }
      let puuid = cache.puuid[riotId];
      if (!puuid) {
        const acc = await get(`${REGION}/riot/account/v1/accounts/by-riot-id/${encodeURIComponent(gameName)}/${encodeURIComponent(tagLine)}`);
        if (!acc) { log(`Aviso: Riot no encuentra la cuenta ${riotId} (${name})`); continue; }
        puuid = cache.puuid[riotId] = acc.puuid;
      }
      out.accounts.push(riotId);
      // Liga: la de la cuenta con más nivel
      const entries = await get(`${PLATFORM}/lol/league/v4/entries/by-puuid/${puuid}`) || [];
      const solo = entries.find(e => e.queueType === 'RANKED_SOLO_5x5');
      if (solo) {
        const r = { tier: solo.tier, div: solo.rank, lp: solo.leaguePoints, w: solo.wins, l: solo.losses, account: riotId };
        const order = t => Object.keys(TIERS).indexOf(t.tier) * 1000 + (4 - ['IV', 'III', 'II', 'I'].indexOf(t.div)) * 100 + t.lp;
        if (!out.rank || order(r) > order(out.rank)) out.rank = r;
      }
      const matchIds = await get(`${REGION}/lol/match/v5/matches/by-puuid/${puuid}/ids?queue=${QUEUE}&startTime=${Math.floor(start / 1000)}&count=100`) || [];
      let fresh = 0;
      for (const id of matchIds) {
        let m = cache.matches[id]?.[puuid];
        if (!m) {
          if (fresh++ >= MAX_NEW) continue;
          const match = await get(`${REGION}/lol/match/v5/matches/${id}`);
          const p = match?.info?.participants?.find(x => x.puuid === puuid);
          if (!p) continue;
          m = { t: match.info.gameStartTimestamp, champ: champFromRiot(p.championName), win: !!p.win, k: p.kills, d: p.deaths, a: p.assists,
            cs: (p.totalMinionsKilled || 0) + (p.neutralMinionsKilled || 0), min: Math.round(match.info.gameDuration / 6) / 10, vis: p.visionScore, pos: p.teamPosition || '' };
          (cache.matches[id] ||= {})[puuid] = m;
        }
        out.games.push(m);
      }
    }
    out.games.sort((a, b) => a.t - b.t);
    players.push(out);
  }
  // Se olvidan las partidas de hace más de un mes
  const old = now.getTime() - 35 * 864e5;
  for (const [id, byP] of Object.entries(cache.matches)) if (Object.values(byP).every(m => m.t < old)) delete cache.matches[id];
  await mkdir(new URL('.', cacheFile), { recursive: true });
  await writeFile(cacheFile, JSON.stringify(cache));
  log(`Riot: ${players.map(p => `${p.name} ${p.games.length}`).join(', ')} partidas esta semana (${calls} llamadas).`);
  return { week: weekLabel(start), since: start.toISOString(), players };
}

// Junta lo de Riot con la pestaña «Soloq» del Excel: las partidas y la liga salen de Riot;
// los campeones asignados, el objetivo y las notas, del Excel.
export function mergeSoloq(sheet, riot, config) {
  const tierName = r => r ? `${TIERS[r.tier] || r.tier}${['MASTER', 'GRANDMASTER', 'CHALLENGER'].includes(r.tier) ? '' : ' ' + r.div} · ${r.lp} LP` : null;
  return {
    week: riot.week, target: sheet.target, source: 'riot',
    players: config.players.map(cp => {
      const s = sheet.players.find(p => normKey(p.name) === normKey(cp.name) || p.role === cp.role) || {};
      const r = riot.players.find(p => normKey(p.name) === normKey(cp.name));
      return {
        name: cp.name, role: cp.role, main: s.main || [], counters: s.counters || [], note: s.note || '',
        games: r ? r.games.map(g => [g.champ, g.win ? 'W' : 'L', g.k, g.d, g.a, g.cs, g.min, null, g.vis]) : [],
        rank: r ? tierName(r.rank) : null, season: r?.rank ? [r.rank.w, r.rank.l] : null,
        accounts: r ? r.accounts : [], linked: !!r,
      };
    }),
  };
}
