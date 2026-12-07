// Prueba la lectura de SoloQ desde Riot con respuestas inventadas (sin clave ni conexión con Riot).
//   node test/riot.mjs                     comprueba la lógica
//   node test/riot.mjs --build fixture.json  además genera la web con esos datos (para verla con scripts/serve.mjs)
import { rm } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { riotSoloq, mergeSoloq, weekStart, weekLabel, champFromRiot } from '../scripts/riot.mjs';

const NOW = new Date('2026-12-09T18:00:00Z'); // miércoles
const ACCOUNTS = { 'Uno#EUW': 'p1', 'Dos#EUW': 'p2', 'Tres#EUW': 'p3' };
const champs = ['MonkeyKing', 'Kaisa', 'Ahri', 'Nunu', 'Jinx'];
const MATCHES = {
  p1: ['EUW1_1', 'EUW1_2', 'EUW1_3'], p2: ['EUW1_4'], p3: ['EUW1_5', 'EUW1_6'],
};
let calls = [], throttled = false;
function fakeFetch(url, opts) {
  calls.push(url);
  assert.equal(opts.headers['X-Riot-Token'], 'clave-de-prueba');
  const json = (body, status = 200) => Promise.resolve({ ok: status < 300, status, headers: new Map([['retry-after', '1']]), json: async () => body });
  let m;
  if ((m = url.match(/by-riot-id\/([^/]+)\/([^/?]+)/))) {
    const id = `${decodeURIComponent(m[1])}#${decodeURIComponent(m[2])}`;
    return ACCOUNTS[id] ? json({ puuid: ACCOUNTS[id] }) : json({}, 404);
  }
  if ((m = url.match(/entries\/by-puuid\/(\w+)/))) {
    if (!throttled) { throttled = true; return json({}, 429); } // Riot pide esperar una vez
    return json(m[1] === 'p1' ? [{ queueType: 'RANKED_FLEX_SR', tier: 'GOLD', rank: 'I', leaguePoints: 1 }, { queueType: 'RANKED_SOLO_5x5', tier: 'EMERALD', rank: 'II', leaguePoints: 45, wins: 60, losses: 50 }]
      : m[1] === 'p3' ? [{ queueType: 'RANKED_SOLO_5x5', tier: 'MASTER', rank: 'I', leaguePoints: 120, wins: 90, losses: 70 }] : []);
  }
  if ((m = url.match(/by-puuid\/(\w+)\/ids\?queue=420&startTime=(\d+)/))) {
    assert.equal(+m[2], weekStart(NOW).getTime() / 1000);
    return json(MATCHES[m[1]] || []);
  }
  if ((m = url.match(/matches\/(EUW1_\d)$/))) {
    const n = +m[1].slice(5);
    const owner = Object.entries(MATCHES).find(([, l]) => l.includes(m[1]))[0];
    return json({ info: { gameStartTimestamp: Date.parse('2026-12-08T20:00:00Z') + n * 3600e3, gameDuration: 1800 + n * 60,
      participants: [{ puuid: 'otro' }, { puuid: owner, championName: champs[n % 5], win: n % 2 === 1, kills: n, deaths: 2, assists: 5, totalMinionsKilled: 180, neutralMinionsKilled: 20, visionScore: 30, teamPosition: 'TOP' }] } });
  }
  return json({}, 500);
}

// Semana: lunes 7 de diciembre a las 00:00 de Madrid = domingo 6 a las 23:00 UTC
assert.equal(weekStart(NOW).toISOString(), '2026-12-06T23:00:00.000Z');
assert.equal(weekLabel(weekStart(NOW)), 'Semana del 7 al 13 de diciembre');
assert.equal(weekLabel(weekStart(new Date('2026-12-30T10:00:00Z'))), 'Semana del 28 de diciembre al 3 de enero');
assert.equal(champFromRiot('MonkeyKing'), 'Wukong');
assert.equal(champFromRiot('Kaisa'), "Kai'Sa");

const cacheFile = new URL('../.cache/riot-test.json', import.meta.url);
await rm(cacheFile, { force: true });
const ids = { Azazel: 'Uno#EUW', Nico: 'Dos#EUW', Sumi: ['Tres#EUW', 'NoExiste#EUW'] };
const opts = { key: 'clave-de-prueba', ids, cacheFile, now: NOW, fetchImpl: fakeFetch, wait: async () => {}, log: () => {} };
const r1 = await riotSoloq(opts);
const first = calls.length;
assert.equal(r1.week, 'Semana del 7 al 13 de diciembre');
assert.deepEqual(r1.players.map(p => p.games.length), [3, 1, 2]);
assert.equal(r1.players[0].rank.tier, 'EMERALD');
assert.equal(r1.players[2].rank.tier, 'MASTER');
assert.deepEqual(r1.players[2].accounts, ['Tres#EUW']); // la que no existe se salta
assert.equal(r1.players[0].games[0].champ, "Kai'Sa");
assert.equal(r1.players[2].games[0].champ, 'Wukong'); // EUW1_5: MonkeyKing
assert.ok(r1.players[0].games[0].t < r1.players[0].games[1].t, 'de la más antigua a la más reciente');

// Segunda vez: ni cuentas ni partidas, solo liga y lista de partidas
calls = [];
await riotSoloq(opts);
// (la cuenta que no existía se vuelve a buscar, por si ya se ha corregido el Riot ID)
assert.ok(!calls.some(u => /by-riot-id\/(Uno|Dos|Tres)|matches\/EUW1_/.test(u)), 'usa la caché');
assert.ok(calls.length < first);

const config = { players: [{ name: 'Azazel', role: 'TOP' }, { name: 'Nico', role: 'JNG' }, { name: 'Sumi', role: 'MID' }, { name: 'Goi', role: 'ADC' }, { name: 'Sergi', role: 'SUP' }] };
const sheet = { week: 'Semana 1', target: 15, players: [{ name: 'AZA', role: 'TOP', main: ['Gnar'], counters: ['Jayce'], games: [['Gnar', 'W']], note: 'Nota del coach' }] };
const merged = mergeSoloq(sheet, r1, config);
assert.equal(merged.source, 'riot');
assert.equal(merged.target, 15);
assert.equal(merged.players.length, 5);
assert.deepEqual(merged.players[0].main, ['Gnar']);
assert.equal(merged.players[0].note, 'Nota del coach');
assert.equal(merged.players[0].rank, 'Esmeralda II · 45 LP');
assert.equal(merged.players[2].rank, 'Maestro · 120 LP');
assert.equal(merged.players[3].linked, false);
assert.equal(merged.players[2].games[0][0], 'Wukong');
console.log('Riot: todo ok');
await rm(cacheFile, { force: true });

// Con --build: genera la web como en GitHub, pero con Riot de mentira
const i = process.argv.indexOf('--build');
if (i > 0) {
  const real = globalThis.fetch;
  globalThis.fetch = (url, o) => String(url).includes('api.riotgames.com') ? fakeFetch(String(url), o) : real(url, o);
  process.env.RIOT_API_KEY = 'clave-de-prueba';
  process.env.RIOT_IDS = JSON.stringify({ Azazel: 'Uno#EUW', Nico: 'Dos#EUW', Sumi: 'Tres#EUW' });
  process.argv.push('--sheet', process.argv[i + 1]);
  throttled = true;
  await rm(new URL('../.cache/riot.json', import.meta.url), { force: true });
  await import('../scripts/build.mjs');
}
