// Convierte las pestañas del Excel en los datos que usa la web.
// Cada pestaña se busca por sus títulos («Fecha», «Campeón», «PRINCIPALES»…), no por celdas fijas,
// para que añadir filas no rompa nada. Si una pestaña no se puede leer, se deja vacía y se avisa.
import { champ, isChamp, normKey } from './champions.mjs';
import { opggIds } from './riot.mjs';
import { canonicalTeams, sameTeam } from './teams.mjs';

const ROLES = ['TOP', 'JNG', 'MID', 'ADC', 'SUP'];
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

// ---------- utilidades de celdas ----------
const at = (g, r, c) => { const v = g?.[r]?.[c]; return v == null ? '' : String(v).trim(); };
const colIdx = s => { let n = 0; for (const ch of s) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
const key = s => normKey(s);
function num(v) {
  const s = String(v ?? '').replace(/[🔼🔽%\s]/gu, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
  if (!s || s === '-' || s.startsWith('#')) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}
const round2 = n => n == null ? null : Math.round(n * 100) / 100;
function find(g, pred, from = 0) {
  for (let r = from; r < g.length; r++) for (let c = 0; c < (g[r]?.length || 0); c++) if (pred(at(g, r, c), r, c)) return [r, c];
  return null;
}
function findAll(g, pred) {
  const out = [];
  for (let r = 0; r < g.length; r++) for (let c = 0; c < (g[r]?.length || 0); c++) if (pred(at(g, r, c), r, c)) out.push([r, c]);
  return out;
}
const stripEmoji = s => String(s).replace(/\p{Extended_Pictographic}|️|‍|[\u{1F1E6}-\u{1F1FF}]|[\u{E0020}-\u{E007F}]/gu, '').replace(/\s+/g, ' ').trim();
const isUpper = s => s === s.toUpperCase() && /\p{L}/u.test(s);
const titleCase = s => s.toLowerCase().replace(/(^|[\s'.-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
function flagCode(s) {
  const m = String(s).match(/[\u{1F1E6}-\u{1F1FF}]{2}/u);
  if (!m) return '';
  return [...m[0]].map(ch => String.fromCharCode(ch.codePointAt(0) - 0x1F1E6 + 65)).join('');
}
function roleOf(v) {
  const k = key(v);
  if (/^(top)/.test(k)) return 'TOP';
  if (/^(jng|jg|jungla|jungle|jung)/.test(k)) return 'JNG';
  if (/^(mid)/.test(k)) return 'MID';
  if (/^(adc|bot|ad)/.test(k)) return 'ADC';
  if (/^(sup|support|supp)/.test(k)) return 'SUP';
  return '';
}

export function makeParser(config, fetchedAt) {
  const now = new Date(fetchedAt);
  const startYear = now.getMonth() + 1 >= config.seasonStartMonth ? now.getFullYear() : now.getFullYear() - 1;
  const yearFor = month => month >= config.seasonStartMonth ? startYear : startYear + 1;
  const aliases = new Map(Object.entries(config.teamAliases || {}).map(([a, b]) => [key(a), b]));
  const iso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

  // Nombres de equipo tal y como se escriben con mayúsculas y minúsculas (en Calendario, LKK…):
  // así «SOLARI ESPORTS» o «PG SHINOBI» salen como «Solari eSports» y «PG Shinobi».
  const known = new Map([[key(config.team), config.team]]);
  const remember = name => { if (name && !isUpper(name) && !known.has(key(name))) known.set(key(name), name); return name; };
  function team(raw) {
    let s = stripEmoji(String(raw).replace(/\((LKK|ACE)\)/gi, ''));
    const a = aliases.get(key(s));
    if (a) return { name: remember(a), orig: s };
    if (known.has(key(s))) return { name: known.get(key(s)), orig: null };
    if (!isUpper(s)) return { name: remember(s), orig: null };
    if (!/^\S{1,4}$/.test(s)) s = titleCase(s); // siglas cortas (GIG, TDM) se quedan igual
    return { name: s, orig: null };
  }
  function parseDate(raw) {
    const s = String(raw).trim();
    let m = s.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/);
    if (m) { const d = +m[1], mo = +m[2]; const y = m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : yearFor(mo); return { d, mo, y }; }
    m = s.toLowerCase().match(/(\d{1,2})\s+de\s+([a-záéíóú]+)/);
    if (m) { const mo = MONTHS.indexOf(m[2]) + 1; if (mo) return { d: +m[1], mo, y: yearFor(mo) }; }
    return null;
  }
  const dateKey = p => p.y * 10000 + p.mo * 100 + p.d;
  function rankText(raw) {
    let s = stripEmoji(raw).replace(/"[^"]*"/g, '').trim();
    if (!s) return '';
    s = titleCase(s);
    if (/^(master|grandmaster|grand master|challenger|maestro|gran maestro|aspirante)\b/i.test(s)) s = s.replace(/\s+(\d+)\s*(lp)?$/i, ' $1 LP');
    return s.replace(/\s+/g, ' ');
  }

  // ---------- Calendario: lista de series ----------
  function series(g) {
    const h = find(g, (v, r, c) => key(v) === 'fecha' && key(at(g, r, c + 1)) === 'equipo' && key(at(g, r, c + 3)) === 'resultado');
    if (!h) throw new Error('no encuentro la tabla Fecha / Equipo / Formato / Resultado');
    const [r0, c] = h;
    const rows = [];
    for (let r = r0 + 1; r < g.length; r++) {
      const fecha = at(g, r, c), eq = at(g, r, c + 1), sc = at(g, r, c + 3);
      if (!fecha && !eq) break;
      const p = parseDate(fecha), m = sc.match(/^(\d+)\s*-\s*(\d+)$/);
      if (!p || !m) continue;
      rows.push({ raw: fecha, p, eq, f: at(g, r, c + 2).toUpperCase(), us: +m[1], them: +m[2], note: at(g, r, c + 4) });
    }
    // Fechas mal escritas (02/10 entre el 29/10 y el 09/11): se corrigen al mes que toca por orden
    let prev = null;
    rows.forEach((s, i) => {
      const next = rows[i + 1]?.p;
      const before = prev && dateKey(s.p) < dateKey(prev);
      const after = prev && next && dateKey(s.p) > dateKey(next) && dateKey(next) >= dateKey(prev);
      if (before || after) {
        let mo = s.p.d >= prev.d ? prev.mo : prev.mo + 1, y = prev.y;
        if (mo > 12) { mo = 1; y++; }
        s.fixed = { d: s.p.d, mo, y };
      }
      prev = s.fixed || s.p;
    });
    const list = rows.map(s => {
      const t = team(s.eq), d = s.fixed || s.p;
      const comp = (s.eq.match(/\((LKK|ACE)\)/i) || [])[1]?.toUpperCase() || null;
      const o = { d: iso(d.y, d.mo, d.d), r: t.name, c: flagCode(s.eq), f: s.f, us: s.us, them: s.them, comp };
      if (s.fixed) o.origDate = s.raw;
      if (t.orig && key(t.orig).length >= key(t.name).length - 1) o.origName = t.orig;
      if (s.note) o.note = s.note;
      return o;
    });
    // Sin bandera en el Excel: se usa la de otra serie contra el mismo equipo
    list.forEach(o => { if (!o.c) o.c = list.find(x => x.c && key(x.r) === key(o.r))?.c || (o.comp ? 'ES' : ''); });
    return list;
  }

  // ---------- Calendario: cuadro del mes ----------
  function events(g) {
    const mPos = find(g, v => MONTHS.includes(v.toLowerCase()));
    if (!mPos) return [];
    const mo = MONTHS.indexOf(at(g, ...mPos).toLowerCase()) + 1, y = yearFor(mo);
    const out = [];
    for (let r = mPos[0]; r < Math.min(g.length, mPos[0] + 30); r++) {
      const w = at(g, r, 1).match(/sem\w*\s*\d+\s*\(\s*(\d+)\s*-\s*(\d+)\s*\)/i);
      if (!w) continue;
      const a = +w[1], b = +w[2];
      for (let di = 0; di < 7; di++) {
        let text = at(g, r, 2 + di);
        if (!text) continue;
        const day = [...Array(b - a + 1)].map((_, i) => a + i).find(d => (new Date(y, mo - 1, d).getDay() + 6) % 7 === di);
        if (!day) continue;
        const date = iso(y, mo, day);
        text = text.replace(/^hoy!?\s*/i, '');
        let m;
        if ((m = text.match(/^entrenamiento\s*(\d{1,2}:\d{2})?/i))) out.push({ date, time: m[1], kind: 'train', title: 'Entrenamiento' });
        else if ((m = text.match(/^(\d{1,2}:\d{2})\s*\|\s*(.+?)(?:\s*\/\s*(LKK|ACE)\s*(?:-\s*(.+?))?)?\s*$/i))) // ronda: «J2», «PlayOffs», «Cuartos»…
          out.push({ date, time: m[1], kind: 'match', rival: team(m[2]).name, comp: m[3]?.toUpperCase() || null, round: m[4] || null });
        else out.push({ date, kind: /noche|navidad|fiesta|libre|vacaciones|descanso|año nuevo|reyes|no hay/i.test(text) ? 'off' : 'note', title: text });
      }
    }
    return out;
  }

  // ---------- Calendario: «Fechas en las que no podemos estar» (debajo del cuadro del mes) ----------
  // Una fila por jugador con lo que haya escrito a mano en las celdas de su derecha: «23 de enero no puedo»,
  // «del 5 al 8 de enero», «2, 3 y 4 de febrero», «del 30 de enero al 2 de febrero», «23/01», «5/01-8/01»…
  // Cada día sale en el calendario como «<jugador> no puede», con su frase entera al pasar el ratón.
  function absences(g) {
    const head = find(g, v => /^fechas en las que no/i.test(v));
    if (!head) return [];
    const names = new Map(config.players.flatMap(p => [[key(p.name), p.name], [key(p.lkk || ''), p.name]]).filter(([k]) => k));
    const out = [];
    const MES = MONTHS.join('|');
    const add = (who, note, d, mo, y) => {
      if (!(d >= 1 && d <= 31 && mo >= 1 && mo <= 12)) return;
      const yy = y ? (y < 100 ? 2000 + y : y) : yearFor(mo);
      const date = iso(yy, mo, d);
      if (!out.some(e => e.date === date && e.who === who)) out.push({ date, kind: 'off', title: `${who} no puede`, who, note, abs: true });
    };
    const span = (who, note, d1, m1, d2, m2, y) => {
      const yy = y ? (y < 100 ? 2000 + y : y) : yearFor(m1);
      const a = new Date(yy, m1 - 1, d1), b = new Date(m2 < m1 ? yy + 1 : yy, m2 - 1, d2);
      for (let t = a, n = 0; t <= b && n < 62; t = new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1), n++) add(who, note, t.getDate(), t.getMonth() + 1, t.getFullYear());
    };
    for (let r = head[0] + 1; r < Math.min(g.length, head[0] + 15); r++) {
      const who = names.get(key(at(g, r, head[1] - 1))) || names.get(key(at(g, r, head[1])));
      if (!who) continue;
      const cells = (g[r] || []).map((_, c) => at(g, r, c)).filter((v, c) => c > head[1] - 1 && v && !names.has(key(v)));
      for (const note of cells) {
        let t = note.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
        let m;
        // «del 30 de enero al 2 de febrero»
        const cross = new RegExp(`(\\d{1,2})\\s*(?:de\\s+)?(${MES})\\s*(?:al?|hasta(?:\\s+el)?|-)\\s*(?:el\\s+)?(\\d{1,2})\\s*(?:de\\s+)?(${MES})`, 'g');
        while ((m = cross.exec(t))) span(who, note, +m[1], MONTHS.indexOf(m[2]) + 1, +m[3], MONTHS.indexOf(m[4]) + 1);
        t = t.replace(cross, ' ');
        // «del 5 al 8 de enero», «5-8 de enero», «2, 3 y 4 de febrero», «23 de enero»
        const inMonth = new RegExp(`((?:\\d{1,2}\\s*(?:,|y|al?|hasta(?:\\s+el)?|-)\\s*(?:el\\s+)?)*\\d{1,2})\\s*(?:de\\s+)?(${MES})`, 'g');
        while ((m = inMonth.exec(t))) {
          const mo = MONTHS.indexOf(m[2]) + 1, nums = m[1].match(/\d{1,2}/g).map(Number);
          if (nums.length === 2 && /\d\s*(?:al?|hasta|-)\s*/.test(m[1])) span(who, note, nums[0], mo, nums[1], mo);
          else nums.forEach(d => add(who, note, d, mo));
        }
        t = t.replace(inMonth, ' ');
        // «23/01», «23/01/27», «5/01-8/01»
        const slash = /(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?(?:\s*(?:-|al?)\s*(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?)?/g;
        while ((m = slash.exec(t))) m[4] ? span(who, note, +m[1], +m[2], +m[4], +m[5], m[3] && +m[3]) : add(who, note, +m[1], +m[2], m[3] && +m[3]);
      }
    }
    return out.sort((a, b) => a.date.localeCompare(b.date));
  }

  // ---------- Nuestro pool y «Counters meta» (debajo de la ficha del rival, en «Rival LKK», «Rival ACE» o «Scrims») ----------
  const capFirst = s => { const t = stripEmoji(s).toLowerCase(); return t.replace(/^([¿¡]?)(\p{L})/u, (m, a, b) => a + b.toUpperCase()); };
  // Leyenda «COLORES NOSOTROS ⏬»: una celda de color y, a su derecha, lo que significa (de mejor a peor)
  const LEVELS_DEFAULT = [['#ffff00', 'Da miedo'], ['#ff0000', 'Muy bueno'], ['#00ff00', 'Buenillo'], ['#ffffff', 'Normal'], ['#9900ff', 'Malo']];
  function poolLegend(g, colors) {
    const h = g && colors && find(g, v => /^colores nosotros/i.test(v));
    if (!h) return null;
    const out = [];
    for (let r = h[0] + 1; r < h[0] + 9; r++) { const hex = colors[r]?.[h[1]], name = at(g, r, h[1] + 1); if (hex && name) out.push([hex, capFirst(name)]); }
    return out.length >= 3 ? out : null;
  }
  // Una columna por jugador (AZA, NICO…) con sus grupos («PRIORITARIOS», «NO FUNCIONAN»…) y, debajo de cada uno, sus campeones;
  // el color de la casilla del nombre dice lo bien que lo lleva
  function ourPool(g, colors, legend) {
    const shorts = config.players.map(p => key(p.short));
    const isNames = row => shorts.filter(s => (row || []).some(v => key(v) === s)).length >= 4;
    const hr = g.findIndex(isNames);
    if (hr < 0) return null;
    const level = hex => { const i = legend.findIndex(([h]) => h === hex); return i < 0 || /normal/i.test(legend[i][1]) ? null : i; };
    const isLabel = v => isUpper(stripEmoji(v)) && !isChamp(v);
    const players = [];
    config.players.forEach(p => {
      const c = (g[hr] || []).findIndex(v => key(v) === key(p.short));
      if (c < 0) return;
      const groups = [];
      let cur = null;
      for (let r = hr + 1; r < Math.min(g.length, hr + 80); r++) {
        if (isNames(g[r]) || /^nombre$/i.test(at(g, r, 1))) break;
        const lab = at(g, r, c);
        if (lab && isLabel(lab)) { cur = { name: capFirst(lab), champs: [] }; groups.push(cur); continue; }
        for (let k = 0; k < 3; k++) {
          const v = at(g, r, c + k);
          if (!v || isLabel(v)) continue;
          if (!cur) { cur = { name: '', champs: [] }; groups.push(cur); }
          const lv = level(colors?.[r]?.[c + k]);
          cur.champs.push(lv == null ? [champ(v)] : [champ(v), lv]);
        }
      }
      players.push({ name: p.name, role: p.role, groups: groups.filter(x => x.champs.length) });
    });
    return players.some(p => p.groups.length) ? players : null;
  }
  // «COUNTERS META 26.22»: por línea, un campeón (y a su lado otros que valen igual) y debajo la lista de contra quién sale
  function metaCounters(g) {
    const h = find(g, v => /^counters meta/i.test(v));
    if (!h) return null;
    const [r0, c0] = h;
    const split = s => [...new Set(s.split(/\s+-\s+|\s*-\s*(?=[A-Z])/).map(x => champ(x.trim())).filter(Boolean))];
    const found = [];
    for (let r = r0 + 1; r < g.length; r++) {
      if (/^nombre$/i.test(at(g, r, 1))) break;
      for (let c = Math.max(0, c0 - 6); c <= c0 + 14; c++) {
        const v = at(g, r, c), list = at(g, r + 1, c + 1);
        if (!v || isUpper(stripEmoji(v)) || !list || !isUpper(list) || /^colores|^counters/i.test(v)) continue;
        const alt = at(g, r, c + 1);
        found.push({ c, champ: champ(v), alt: alt && isUpper(alt) ? split(alt) : [], vs: split(list) });
      }
    }
    if (!found.length) return null;
    const first = Math.min(...found.map(e => e.c));
    const by = Object.fromEntries(ROLES.map(x => [x, []]));
    found.forEach(({ c, ...e }) => { const role = ROLES[Math.round((c - first) / 4)]; if (role) by[role].push(e); });
    const m = at(g, ...h).match(/(\d+\.\d+)(?:\s*\(([^)]*)\))?/);
    return { title: capFirst(at(g, ...h)).replace(/\(.*$/, '').trim(), patch: m ? m[1] : '', note: m?.[2] ? capFirst(m[2]) : '', by };
  }

  // ---------- LKK: clasificación por grupos ----------
  function lkk(g) {
    const out = {};
    findAll(g, (v, r, c) => key(v) === 'equipo' && /games|jug/.test(key(at(g, r, c + 1)))).forEach(([r0, c]) => {
      const label = find(g, (v, r, cc) => r < r0 && /^grupo/i.test(v) && Math.abs(cc - c) <= 1);
      const name = label ? titleCase(at(g, ...label)) : `Grupo ${Object.keys(out).length + 1}`;
      const rows = [];
      for (let r = r0 + 1; r < g.length; r++) {
        const t = at(g, r, c);
        if (!t || key(t) === 'total') break;
        const row = [team(t.replace(/\*/g, '')).name, num(at(g, r, c + 1)) ?? 0, num(at(g, r, c + 2)) ?? 0];
        if (t.includes('*')) row.push('*');
        rows.push(row);
      }
      out[name] = rows;
    });
    return out;
  }

  // ---------- Playoffs LKK: los 6 seeds y los mapas de cada partido del cuadro ----------
  // Bajo «Seeds», una fila por seed (puesto y equipo; un seed sin decidir lleva sus candidatos con «/»).
  // Cada partido es una caja que empieza por «W1 · BO3» (o L1…, «Gran final · BO5») con los dos equipos debajo y sus mapas a la derecha.
  function playoffs(g) {
    const s = find(g, v => key(v) === 'seeds');
    if (!s) return null;
    const seeds = [1, 2, 3, 4, 5, 6].map(i => at(g, s[0] + i, s[1] + 1));
    const results = {};
    findAll(g, v => /^(W[1-5]|L[1-4]|Gran final)\s*·\s*BO\d/i.test(v)).forEach(([r, c]) => {
      const m = at(g, r, c).match(/^(W[1-5]|L[1-4]|Gran final)/i)[1];
      const a = num(at(g, r + 1, c + 1)), b = num(at(g, r + 2, c + 1));
      if (a != null && b != null) results[/^gran/i.test(m) ? 'GF' : m.toUpperCase()] = `${a}-${b}`;
    });
    return seeds.some(Boolean) ? { seeds, results } : null;
  }

  // ---------- Fichas de rivales (Rival LKK, Rival ACE, Scrims) ----------
  function scout(g, ctx, evs, opgg) {
    const nameRaw = at(g, 1, 2);
    if (!nameRaw) return null;
    const t = team(nameRaw);
    const p = parseDate(at(g, 1, 6));
    const players = ROLES.map((role, i) => {
      const c = 3 + i * 4;
      const head = at(g, 5, c);
      const ign = (head.match(/"([^"]+)"/) || [])[1];
      const main = [0, 1, 2].map(k => [at(g, 6, c + k), num(at(g, 4, c + k))]).filter(x => x[0]).map(([n, gms]) => [champ(n), gms]);
      const more = [12, 18, 24].flatMap(r => [0, 1, 2].map(k => at(g, r, c + k))).filter(Boolean).map(champ);
      const o = { role, rank: rankText(head), main, more };
      if (ign) o.ign = ign;
      return o;
    });
    const results = [];
    for (let r = 1; r < 12; r++) { const j = at(g, r, 19); if (/^J\d+/i.test(j)) results.push([j.toUpperCase(), at(g, r, 20), team(at(g, r, 21)).name]); }
    const date = p ? iso(p.y, p.mo, p.d) : null;
    // «LO JUEGAN ELLOS» (a la derecha de la ficha): campeones suyos y, debajo de cada uno, los que le counterean.
    // Cada fila es de una línea: la que más se repite entre sus campeones en la ficha (o, si no hay, la de la fila anterior).
    const theyPlay = [];
    const lj = find(g, v => /^lo juegan ellos/i.test(v));
    if (lj) {
      const roleIn = n => players.find(pl => pl.main.some(m => m[0] === n) || pl.more.includes(n))?.role;
      const split = x => [...new Set(x.split(/\s*-\s*/).map(y => champ(y.trim())).filter(Boolean))];
      let last = null;
      for (let r = lj[0] + 1; r < g.length; r++) {
        const row = [];
        for (let c = Math.max(0, lj[1] - 3); c <= lj[1] + 12; c++) {
          const v = at(g, r, c), list = at(g, r + 1, c + 1);
          if (!v || isUpper(stripEmoji(v)) || !list || !isUpper(list)) continue;
          row.push({ champ: champ(v), vs: split(list) });
        }
        if (!row.length) continue;
        // Una fila con el mismo campeón repetido es un flex pick: un counter distinto por línea
        const flex = row.length > 1 && row.every(e => e.champ === row[0].champ);
        const known = row.map(e => roleIn(e.champ)).filter(Boolean);
        const rowRole = known.sort((a, b2) => known.filter(x => x === b2).length - known.filter(x => x === a).length)[0] || last;
        row.forEach(e => {
          const role = flex ? 'FLEX' : rowRole || roleIn(e.champ) || 'TOP';
          theyPlay.push({ ...e, role });
        });
        if (!flex && rowRole) last = rowRole;
      }
    }
    let label = ctx;
    if (ctx !== 'Scrim') { const ev = evs.find(e => e.kind === 'match' && sameTeam(e.rival, t.name)); if (ev?.round) label = `${ctx} · ${ev.round}`; }
    return {
      name: t.name, ctx: label, date, time: at(g, 2, 6), elo: rankText(at(g, 2, 2)),
      bans: at(g, 2, 12).split(/\s+-\s+|\s*-\s*$/).map(s => s.trim()).filter(Boolean).map(champ),
      notes: [1, 2, 3].map(r => at(g, r, 15)).filter(Boolean).map(s => champ(s) + (/\?/.test(s) ? '?' : '')),
      results, players, theyPlay,
      opgg: opgg || null, riotIds: opgg ? opggIds(opgg) : [],
    };
  }

  // ---------- Enlaces de op.gg de cada equipo (pestaña LKK: «opgg» con el enlace y, a su derecha, el equipo) ----------
  function teamLinks(g, grid, ctx) {
    const out = [];
    (grid || []).forEach((row, r) => (row || []).forEach((url, c) => {
      const ids = url ? opggIds(url) : [];
      if (!ids.length) return;
      const raw = [1, 2].map(k => at(g, r, c + k)).find(Boolean);
      if (!raw || sameTeam(raw, config.team)) return;
      const t = team(raw);
      if (!out.some(x => x.name === t.name)) out.push({ name: t.name, ctx, opgg: url, riotIds: ids });
    }));
    return out;
  }

  // ---------- Datos Scrims / Datos Ligas ----------
  function champStats(g) {
    const h = find(g, (v, r, c) => key(v) === 'campeon' && /posic/.test(key(at(g, r, c + 1))));
    if (!h) throw new Error('no encuentro la tabla Campeón / Posición');
    const [r0, c] = h;
    const list = [];
    for (let r = r0 + 1; r < g.length; r++) {
      const n = at(g, r, c);
      if (!n) { if (r > r0 + 2) break; continue; }
      const games = num(at(g, r, c + 2)); if (!games) continue;
      list.push([champ(n), roleOf(at(g, r, c + 1)), games, num(at(g, r, c + 3)) ?? 0]);
    }
    const gp = find(g, (v, r, cc) => key(v) === 'games' && num(at(g, r, cc + 1)) != null);
    const maps = gp ? num(at(g, gp[0], gp[1] + 1)) : null;
    const bh = find(g, v => /^bans/.test(key(v)));
    const bans = [];
    if (bh) {
      const [br, bc] = bh;
      for (let r = br + 2; r < g.length; r++) {
        const n = at(g, r, bc); const cnt = num(at(g, r, bc + 1));
        if (!n) break;
        if (cnt) bans.push([champ(n), cnt]);
      }
    }
    return { list, maps, bans };
  }

  // ---------- Matchups: blind / counter por campeón y resumen por jugador ----------
  function matchups(g) {
    const pick = Object.fromEntries(ROLES.map(r => [r, []]));
    let role = 0;
    for (let r = 0; r < g.length; r++) {
      const b = at(g, r, 1);
      if (/^1\s*vez/i.test(b)) { role++; continue; }
      if (key(at(g, r, 2)) === 'partidas' && b && role < 5) {
        pick[ROLES[role]].push([champ(b), num(at(g, r + 2, 3)) ?? 0, num(at(g, r + 2, 5)) ?? 0, num(at(g, r + 3, 3)) ?? 0, num(at(g, r + 3, 5)) ?? 0]);
      }
    }
    const players = config.players.map(p => ({ ...p, unique: null, bp: [0, 0], cp: [0, 0], bestBP: [], bestCP: [], avoidBP: [], avoidCP: [] }));
    const u = find(g, v => /^camp\w*unicos/.test(key(v)));
    if (u) {
      const [ur, uc] = u;
      const head = g[ur - 1] || [];
      const rowOf = label => { for (let r = ur; r < ur + 12; r++) if (key(at(g, r, uc)) === key(label)) return r; return -1; };
      players.forEach(p => {
        const c = head.findIndex(v => key(v) === key(p.short));
        if (c < 0) return;
        const val = label => { const r = rowOf(label); return r < 0 ? 0 : num(at(g, r, c)) ?? 0; };
        p.unique = val('Campeones Únicos');
        p.bp = [val('Games BP'), val('Victorias BP')];
        p.cp = [val('Games CP'), val('Victorias CP')];
      });
    }
    const lists = (label, bestKey, avoidKey) => {
      const pos = find(g, v => key(v) === key(label));
      if (!pos) return;
      const hr = pos[0] + 1, head = g[hr] || [];
      players.forEach(p => {
        const cols = head.map((v, i) => key(v) === key(p.short) ? i : -1).filter(i => i >= 0);
        [bestKey, avoidKey].forEach((k, idx) => {
          const c = cols[idx]; if (c == null) return;
          let empty = 0;
          for (let r = hr + 1; r < g.length && empty < 5; r++) {
            const rowVals = (g[r] || []).slice(Math.min(...cols) - 1, Math.max(...cols) + 2).map(String).join('');
            if (/mejores|evitar|pir[aá]mide/i.test(rowVals)) break;
            const v = at(g, r, c);
            if (!rowVals.trim()) { empty++; continue; }
            empty = 0;
            if (v) p[k].push(champ(v));
          }
        });
      });
    };
    lists('MEJORES BLINDPICKS', 'bestBP', 'avoidBP');
    lists('MEJORES COUNTERPICKS', 'bestCP', 'avoidCP');
    return { pick, players };
  }

  // ---------- Tier Players ----------
  function tier(g, standings) {
    const h = find(g, (v, r, c) => key(v) === 'equipo' && key(at(g, r, c + 1)) === 'jugador');
    if (!h) throw new Error('no encuentro Equipo / Jugador');
    const [r0, c] = h;
    const played = new Map(Object.values(standings).flat().map(x => [key(x[0]), x[1]]));
    const out = [];
    for (let r = r0 + 1; r < g.length; r++) {
      const tm = at(g, r, c), pl = at(g, r, c + 1);
      if (!tm && !pl) break;
      const m = pl.match(/^(.*?)\s*\((\d+)\)\s*$/);
      const tName = team(tm).name;
      const v = k => round2(num(at(g, r, c + k)));
      out.push([tName, m ? m[1] : pl, m ? +m[2] : played.get(key(tName)) ?? null, roleOf(at(g, r, c + 2)), v(3), v(4), v(5), v(6), v(7), v(8), v(9), v(10), v(11)]);
    }
    return out;
  }

  // ---------- Karkup: nuestras partidas de LKK mapa a mapa ----------
  function karkup(g, tierRows) {
    const t = find(g, (v, r, c) => c <= 2 && key(v).startsWith(key(config.team)));
    if (!t) throw new Error(`no encuentro el bloque ${config.team}`);
    const [tr] = t;
    const hr = find(g, (v, r, c) => r > tr && key(v) === 'kills', tr)[0];
    const head = g[hr] || [];
    const blocks = head.map((v, i) => key(v) === 'kills' ? i : -1).filter(i => i >= 0);
    const end = (() => { for (let r = hr + 1; r < g.length; r++) if (/^suma/i.test(at(g, r, 1))) return r; return hr + 20; })();
    const first = blocks[0];
    const teamKills = [];
    for (let c = first; c < first + 14; c++) if (/^G\d+$/i.test(at(g, tr, c))) teamKills.push(num(at(g, tr, c + 1)));
    const nMaps = teamKills.length || 0;
    const tierByKey = new Map(tierRows.filter(x => key(x[0]) === key(config.team)).map(x => [key(x[1]), x]));
    const cfgByLkk = new Map(config.players.map(p => [key(p.lkk), p]));
    const players = [];
    blocks.forEach(c => {
      let name = '';
      for (let r = tr + 1; r < hr; r++) if (at(g, r, c)) name = at(g, r, c);
      if (!name) return;
      const off = label => { for (let k = 0; k < 14; k++) if (key(at(g, hr, c + k)) === key(label)) return c + k; return -1; };
      const cols = ['Kills', 'Deaths', 'Asists', 'KP%', 'Min', 'Cs', 'Dmg', 'Oro', 'Visión'].map(off);
      const maps = [];
      for (let r = hr + 1, i = 0; r < end && i < nMaps; r++, i++) {
        const vals = cols.map(cc => cc < 0 ? null : num(at(g, r, cc)));
        maps.push(vals[0] == null && vals[4] == null ? null : vals.map(round2));
      }
      if (!maps.some(Boolean)) return;
      const tierRow = tierByKey.get(key(name));
      const display = tierRow ? tierRow[1] : cfgByLkk.get(key(name))?.lkk || (isUpper(name) ? titleCase(name) : name);
      const role = tierRow?.[3] || cfgByLkk.get(key(name))?.role || '';
      players.push([display, role, maps]);
    });
    players.sort((a, b) => ROLES.indexOf(a[1]) - ROLES.indexOf(b[1]));
    return { teamKills, players };
  }

  // ---------- Soloq ----------
  function soloq(g) {
    const shortTo = new Map(config.players.map(p => [key(p.short), p]));
    const out = { week: '', target: null, players: [] };
    const semana = find(g, v => /^semana\s*\d+/i.test(v));
    // Cada bloque empieza en la fila «rol | jugador» (TOP | AZA); encima van sus campeones
    const anchors = findAll(g, (v, r, c) => c === 2 && roleOf(v) && shortTo.has(key(at(g, r, 3))));
    for (const [ar] of anchors) {
      const pr = ar - 1;
      const role = roleOf(at(g, ar, 2)), short = at(g, ar, 3);
      const cfg = shortTo.get(key(short));
      if (!out.week) {
        out.week = [semana ? at(g, ...semana) : '', at(g, ar + 1, 2)].filter(Boolean).join(' · ');
        out.target = num((at(g, ar + 1, 3).match(/\d+/) || [])[0]);
      }
      // Solo se fían los campeones si la fila lleva la etiqueta PRINCIPALES
      const pc = (g[pr] || []).findIndex(v => key(v) === 'principales');
      const champsIn = cols => pc < 0 ? [] : cols.map(c => at(g, pr, c)).filter(v => v && isChamp(v)).map(champ);
      const cIdx = (() => { for (let c = pc + 1; c < pc + 8; c++) if (key(at(g, pr, c)) === 'counters') return c; return pc + 4; })();
      const hdr = find(g, (v, r, c) => r > pr && c === 1 && key(v) === 'games', pr + 1);
      if (!hdr) continue;
      const hr = hdr[0];
      const col = label => { const h = g[hr] || []; return h.findIndex(v => key(v).startsWith(key(label))); };
      const C = { champ: col('Campeón'), res: col('Resultado'), k: col('Kills'), m: col('Muertes'), a: col('Asistencias'), cs: col('Cs'), min: col('Min'), vis: col('Punt') };
      const tagCol = C.vis + 2;
      const games = []; let note = '';
      for (let r = hr + 1; r < g.length; r++) {
        if (num(at(g, r, 1)) == null) break;
        const extra = at(g, r, tagCol);
        if (extra.length > 20) note = extra;
        const ch = at(g, r, C.champ);
        if (!ch) continue;
        const res = /^w|vic|gan/i.test(at(g, r, C.res)) ? 'W' : 'L';
        const k = num(at(g, r, C.k));
        if (k == null) { games.push([champ(ch), res]); continue; }
        const row = [champ(ch), res, k, num(at(g, r, C.m)), num(at(g, r, C.a)), num(at(g, r, C.cs)) || null, num(at(g, r, C.min)) || null, extra && extra.length <= 20 ? extra : null, num(at(g, r, C.vis))];
        while (row.length > 2 && row[row.length - 1] == null) row.pop();
        games.push(row);
      }
      const o = { name: cfg?.name || titleCase(short), role: role || cfg?.role || '', main: champsIn([pc + 1, pc + 2, pc + 3]), counters: champsIn([cIdx + 1, cIdx + 2]), games };
      if (note) o.note = note;
      out.players.push(o);
    }
    return out;
  }

  // ---------- Meta Comp ----------
  function meta(g) {
    const ROLECOLS = [['TOP', 'D', 'F'], ['JNG', 'I', 'K'], ['MID', 'N', 'P'], ['ADC', 'S', 'U'], ['SUP', 'X', 'Z']].map(([r, ...cs]) => [r, cs.map(colIdx)]);
    const TIERNAMES = [[/pick\s*o\s*ban/i, 'Pick o ban'], [/muy fuerte/i, 'Picks muy fuertes'], [/intermedio/i, 'Tier intermedio'], [/situacional|sitiacional|otras/i, 'Situacionales']];
    const tierName = s => (TIERNAMES.find(([re]) => re.test(s)) || [null, s])[1];
    const listStart = find(g, v => /^tier list/i.test(v)) || [g.length];
    const tiers = [];
    let cur = null;
    for (let r = 0; r < listStart[0]; r++) {
      for (let k = r; k <= r + 1; k++) { const b = at(g, k, 1); if (b && (!cur || cur[0] !== tierName(b)) && TIERNAMES.some(([re]) => re.test(b))) { cur = [tierName(b), Object.fromEntries(ROLES.map(x => [x, []]))]; tiers.push(cur); break; } }
      if (!cur) continue;
      ROLECOLS.forEach(([role, cs]) => cs.forEach(c => {
        const n = at(g, r, c);
        if (!n || key(at(g, r + 1, c + 1)) !== 'presencia') return;
        const pres = at(g, r + 2, c + 1), wr = at(g, r + 4, c + 1);
        const e = [champ(n), num(pres), num(wr)];
        const trend = /🔼/u.test(pres) ? 'up' : /🔽/u.test(pres) ? 'down' : null;
        if (trend) e.push(trend);
        cur[1][role].push(e);
      }));
    }
    const blind = Object.fromEntries(ROLES.map(x => [x, []]));
    const bh = find(g, (v, r, c) => key(v) === 'blindpicks');
    if (bh) {
      const hr = find(g, (v, r, c) => r > bh[0] && key(v) === 'top' && c >= bh[1] - 1, bh[0])?.[0] ?? bh[0] + 5;
      const heads = (g[hr] || []).map((v, c) => [roleOf(v), c]).filter(([rl, c]) => rl && c >= bh[1] - 1);
      heads.forEach(([role, c]) => {
        for (let r = hr + 1; r < g.length; r++) {
          const n = at(g, r, c), p = at(g, r + 1, c + 1);
          if (n && /%/.test(p) && !/%/.test(n)) blind[role].push([champ(n), num(p)]);
        }
      });
    }
    const lists = [];
    let lp = listStart[0] < g.length ? listStart : null, from = 0;
    while ((lp = find(g, (v, r, c) => c === 1 && /^tier list/i.test(v), from))) {
      const [r0] = lp; from = r0 + 1;
      const name = at(g, r0, 1).replace(/proplayers/i, 'pro players').replace(/^Tier List/i, 'Tier list');
      const o = Object.fromEntries(ROLES.map(x => [x, []]));
      for (let r = r0; r < g.length; r++) {
        if (r > r0 && (at(g, r, 1) || !ROLECOLS.some(([, cs]) => cs.some(c => at(g, r, c))))) break;
        ROLECOLS.forEach(([role, cs]) => cs.forEach(c => {
          const v = at(g, r, c); if (!v) return;
          o[role].push(champ(v) + (/🔥/u.test(v) ? '*' : /💩/u.test(v) ? '!' : ''));
        }));
      }
      lists.push([name, o]);
    }
    const pt = find(g, v => /^tier list parche/i.test(v));
    let patch = '';
    if (pt) { const m = at(g, ...pt).match(/parche\s*([\d.]+)\s*\/?\s*(.*)$/i); if (m) patch = `Parche ${m[1]}${m[2] ? ' · ' + m[2].trim().toLowerCase() : ''}`; }
    const worlds = find(g, v => /worlds/i.test(v));
    const blindNote = worlds ? [at(g, ...worlds), at(g, worlds[0] + 2, worlds[1])].filter(Boolean).join(', parche ') : '';
    return { patch, tiers, blind, blindNote, lists };
  }

  // ---------- Horarios semanales (colores) ----------
  function avail(g, colors) {
    const cls = hex => {
      if (!hex) return null;
      const [r, gg, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
      if (r > 235 && gg > 235 && b > 235) return null;
      if (gg > 150 && r < 150) return 'g';
      if (r > 180 && gg > 150 && b < 150) return 'y';
      if (r > 150 && gg < 120) return 'r';
      return null;
    };
    const people = [];
    let hours = null;
    for (let r = 0; r < g.length; r++) {
      if (key(at(g, r, 2)) !== 'lunes') continue;
      const name = at(g, r, 1);
      const hrs = [];
      for (let k = r + 1; k < r + 12 && /^\d{1,2}:\d{2}/.test(at(g, k, 1)); k++) hrs.push(k);
      hours ||= hrs.map(k => at(g, k, 1).slice(0, 5));
      const grid = hrs.map(k => [...Array(7)].map((_, d) => cls(colors?.[k]?.[2 + d]) || '-').join(''));
      people.push([name, grid.some(s => /[gry]/.test(s)) ? grid : null]);
    }
    const w = find(g, v => /del\s*0?\d+\s*al\s*\d+/i.test(v));
    const wm = w && at(g, ...w).match(/del\s*0?(\d+)\s*al\s*0?(\d+)/i);
    return { week: wm ? `Semana del ${wm[1]} al ${wm[2]}` : '', hours: hours || [], people };
  }

  return { series, events, absences, poolLegend, ourPool, metaCounters, LEVELS_DEFAULT, lkk, playoffs, scout, teamLinks, champStats, matchups, tier, karkup, soloq, meta, avail };
}

// Junta todo. `sheet` = { fetchedAt, tabs: { nombre: filas[][] }, colors: { 'Horarios semanales': hex[][] } }
export function parseSheet(sheet, config) {
  const P = makeParser(config, sheet.fetchedAt);
  const warnings = [];
  const tab = (name, optional = false) => {
    const k = Object.keys(sheet.tabs).find(t => normKey(t) === normKey(name));
    if (!k && !optional) warnings.push(`Falta la pestaña «${name}»`);
    return k ? sheet.tabs[k] : [];
  };
  const safe = (label, fn, fallback) => { try { return fn(); } catch (e) { warnings.push(`${label}: ${e.message}`); return fallback; } };

  const cal = tab('Calendario');
  const SERIES = safe('Calendario', () => P.series(cal), []);
  const EVENTS = safe('Calendario (mes)', () => P.events(cal), []);
  EVENTS.push(...safe('Calendario (no podemos)', () => P.absences(cal), []));
  const LKK = safe('LKK', () => P.lkk(tab('LKK')), {});
  const PLAYOFFS = safe('Playoffs LKK', () => P.playoffs(tab('Playoffs LKK', true)), null);
  const SCOUT = [['Rival ACE', 'ACE'], ['Rival LKK', 'LKK'], ['Scrims', 'Scrim']]
    .map(([t, ctx]) => safe(t, () => P.scout(tab(t), ctx, EVENTS, sheet.links?.[t]), null)).filter(Boolean);
  // Equipos con op.gg en el Excel pero sin ficha de scouting: su ficha sale solo de Riot
  const OPGG = safe('LKK (op.gg)', () => P.teamLinks(tab('LKK'), sheet.linkGrids?.LKK, 'LKK'), [])
    .filter(o => !SCOUT.some(t => sameTeam(t.name, o.name)));
  const scr = safe('Datos Scrims', () => P.champStats(tab('Datos Scrims')), { list: [], maps: 0, bans: [] });
  const lig = safe('Datos Ligas', () => P.champStats(tab('Datos Ligas')), { list: [], maps: 0, bans: [] });
  const mu = safe('Matchups', () => P.matchups(tab('Matchups')), { pick: {}, players: config.players });
  const TIER = safe('Tier Players', () => P.tier(tab('Tier Players'), LKK), []);
  const KARKUP = safe('Karkup', () => P.karkup(tab('Karkup'), TIER), { teamKills: [], players: [] });
  const SOLOQ = safe('Soloq', () => P.soloq(tab('Soloq')), { week: '', target: null, players: [] });
  const META = safe('Meta Comp', () => P.meta(tab('Meta Comp')), { patch: '', tiers: [], blind: {}, lists: [] });
  // Nuestro pool y los counters del meta: se copian en cada ficha; se coge la primera pestaña que los tenga
  const POOL_TABS = ['Rival LKK', 'Rival ACE', 'Scrims'];
  const LEVELS = POOL_TABS.map(t => safe(t + ' (leyenda)', () => P.poolLegend(tab(t, true), sheet.colors?.[t]), null)).find(Boolean) || P.LEVELS_DEFAULT;
  const poolFrom = POOL_TABS.find(t => safe(t + ' (pool)', () => P.ourPool(tab(t, true), sheet.colors?.[t], LEVELS), null));
  const ctrFrom = POOL_TABS.find(t => safe(t + ' (counters)', () => P.metaCounters(tab(t, true)), null));
  const OURPICKS = {
    levels: LEVELS.map(l => l[1]),
    pool: poolFrom ? P.ourPool(tab(poolFrom, true), sheet.colors?.[poolFrom], LEVELS) : null, poolFrom: poolFrom || '',
    counters: ctrFrom ? P.metaCounters(tab(ctrFrom, true)) : null, countersFrom: ctrFrom || '',
  };
  // Flex picks de las fichas («Poppy» tres veces, cada una con sus counters): cada lista va a la línea de sus counters,
  // la que más se repite entre ellos según el resto del Excel (meta, nuestro pool, fichas y counters ya colocados)
  safe('Fichas (flex)', () => {
    const votes = new Map();
    const vote = (c, r) => { if (!c || !ROLES.includes(r)) return; const m = votes.get(c) || {}; m[r] = (m[r] || 0) + 1; votes.set(c, m); };
    META.tiers.forEach(([, by]) => Object.entries(by).forEach(([r, l]) => l.forEach(e => vote(e[0], r))));
    META.lists.forEach(([, by]) => Object.entries(by).forEach(([r, l]) => l.forEach(n => vote(champ(n), r))));
    Object.entries(OURPICKS.counters?.by || {}).forEach(([r, l]) => l.forEach(e => [e.champ, ...e.alt, ...e.vs].forEach(c => vote(c, r))));
    (OURPICKS.pool || []).forEach(p => p.groups.forEach(g => g.champs.forEach(([c]) => vote(c, p.role))));
    SCOUT.forEach(t => {
      t.players.forEach(p => [...p.main.map(m => m[0]), ...p.more].forEach(c => vote(c, p.role)));
      (t.theyPlay || []).forEach(e => { if (e.role !== 'FLEX') e.vs.forEach(v => vote(v, e.role)); });
    });
    SCOUT.forEach(t => (t.theyPlay || []).forEach(e => {
      if (e.role !== 'FLEX') return;
      const tot = {};
      e.vs.forEach(v => { const m = votes.get(v) || {}, n = Object.values(m).reduce((a, b) => a + b, 0); Object.entries(m).forEach(([r, k]) => { tot[r] = (tot[r] || 0) + k / n; }); });
      const best = Object.entries(tot).sort((a, b) => b[1] - a[1])[0];
      if (best) { e.role = best[0]; e.flex = true; }
    }));
  }, null);
  const AVAIL = safe('Horarios semanales', () => P.avail(tab('Horarios semanales'), sheet.colors?.['Horarios semanales']), { week: '', hours: [], people: [] });

  // Un solo nombre por equipo aunque en cada pestaña se escriba de una forma («R. Wolvs» en el Calendario,
  // «Red Wolves» en la ficha): así cuadran el historial, el próximo rival y su ficha
  const allNames = [...SERIES.map(s => s.r), ...EVENTS.map(e => e.rival), ...SCOUT.map(t => t.name), ...SCOUT.flatMap(t => t.results.map(r => r[2])),
    ...Object.values(LKK).flat().map(r => r[0]), ...TIER.map(r => r[0]), ...OPGG.map(o => o.name)];
  const rename = canonicalTeams(allNames, [config.team]);
  const to = n => rename.get(n) || n;
  SERIES.forEach(s => { if (rename.has(s.r)) { s.origName ||= s.r; s.r = to(s.r); } });
  EVENTS.forEach(e => { if (e.rival) e.rival = to(e.rival); });
  SCOUT.forEach(t => { t.name = to(t.name); t.results.forEach(r => { r[2] = to(r[2]); }); });
  Object.values(LKK).forEach(g => g.forEach(r => { r[0] = to(r[0]); }));
  TIER.forEach(r => { r[0] = to(r[0]); });
  OPGG.forEach(o => { o.name = to(o.name); });
  const TEAM_NAMES = [...rename].map(([from, name]) => [from, name]);

  // Pestañas de la web: van tal cual y las interpreta la página (así puede refrescarlas sin esperar a la próxima publicación)
  const SHEET_WEB = { 'Replays': tab('Replays', true), 'Desde la web': tab('Desde la web', true) };

  return {
    UPDATED: sheet.fetchedAt, SHEET_WEB, WARNINGS: warnings, TEAM_NAMES,
    SERIES, EVENTS, LKK, PLAYOFFS, SCOUT, OPGG,
    CHAMPS: { scrims: scr.list, liga: lig.list }, MAPS_PLAYED: { scrims: scr.maps, liga: lig.maps },
    BANS: { scrims: scr.bans, liga: lig.bans },
    PICKTYPE: mu.pick, PLAYERS: mu.players, KARKUP, TIER, SOLOQ, META, AVAIL, OURPICKS,
  };
}
