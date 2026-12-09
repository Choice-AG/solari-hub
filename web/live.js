/* ---------------- CAMBIOS DESDE LA WEB ----------------
   Lo que se apunta o se cambia en la web se guarda en dos pestañas propias del Excel, «Replays» y «Desde la web»,
   a través del puente (Google Apps Script, carpeta puente/). Las pestañas del coach no se tocan nunca:
   la web parte de lo suyo y le aplica encima lo cambiado aquí. */
const WEB_TAB = 'Desde la web', REPLAY_TAB = 'Replays';
// Pestaña «Replays»: una fila por jugador y partida. Primero lo de la partida, luego lo del equipo,
// luego lo de cada jugador; los objetivos del equipo y el código de la partida, al final.
const REPLAY_HEADER = ['Fecha', 'Rival', 'Tipo', 'Duración', 'Equipo', 'Lado', 'Resultado', 'Rol', 'Jugador', 'Campeón', 'Nivel',
  'K', 'M', 'A', 'CS', 'Oro', 'Daño', 'Daño recibido', 'Mitigado', 'Visión', 'Guardianes', 'Quitados', 'Control', 'Daño a torres',
  'CC (s)', 'Muerto (s)', 'Multikill', 'Hechizos', 'Runas', 'Objetos', 'Torres', 'Dragones', 'Barones', 'Larvas', 'Heraldos', 'Inhibidores', 'Partida'];
const MULTI = ['', '', 'Doble', 'Triple', 'Cuádruple', 'Pentakill'];
// Nombre ↔ id de objetos, hechizos y runas (de Riot, en español), para guardar nombres legibles y volver a sacar los iconos
const byName = obj => new Map(Object.entries(obj || {}).map(([id, v]) => [norm(Array.isArray(v) ? v[1] : v), id]));
const ITEM_ID = byName(ICONS.items), SPELL_ID = byName(ICONS.spells), RUNE_ID = byName(ICONS.runes);
const itemName = id => ICONS.items?.[id] || (id ? String(id) : '');
const spellName = id => ICONS.spells?.[id]?.[1] || (id ? String(id) : '');
const runeName = id => ICONS.runes?.[id]?.[1] || (id ? String(id) : '');
const fromName = (map, text) => map.get(norm(text)) || (/^\d+$/.test(text) ? text : '');
// Los 6 huecos de objetos y el abalorio aparte (en el Excel van seguidos, sin huecos vacíos)
const TRINKETS = new Set(['3340', '3363', '3364', '3330', '3513']);
const itemSlots = ids => { const t = ids.find(id => TRINKETS.has(id)) || '', rest = ids.filter(id => id && id !== t).slice(0, 6); return [...rest, ...Array(6 - rest.length).fill(''), t]; };
const mmss = min => { const s = Math.round(min * 60); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const toMin = v => { const m = String(v).match(/^(\d+):(\d{2})$/); return m ? +m[1] + m[2] / 60 : cellNum(v); };
const BRIDGE = D.BRIDGE || null;
const WHO_KEY = 'solari-hub-who';
const WHO_OPTIONS = [...PLAYERS.map(p => p.name), 'Coach'];
const BASE_SERIES = [...SERIES];
const BASE_AVAIL = AVAIL.people.map(p => p[1]);
const live = { busy: false, version: 0 };
let REPLAYS = [], WEB = [];
state.avEdit = null;

const cellNum = v => {
  let s = String(v ?? '').replace(/\s/g, '');
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '');
  const n = parseFloat(s.replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
};
const toIso = s => {
  let m = String(s).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? m[0] : '';
};
const toDmy = iso => iso.split('-').reverse().join('/');
const headerAt = (rows, a, b) => rows.findIndex(r => r.some(v => norm(String(v)) === a) && r.some(v => norm(String(v)) === b));

// Lo que va en la fila de cada equipo (encima de sus 5 jugadores) y no se repite en las de los jugadores
const REPLAY_TEAM_COLS = ['Fecha', 'Rival', 'Tipo', 'Duración', 'Equipo', 'Lado', 'Resultado', 'Torres', 'Dragones', 'Barones', 'Larvas', 'Heraldos', 'Inhibidores', 'Partida'];
function parseReplays(rows) {
  const h = headerAt(rows, 'partida', 'jugador');
  if (h < 0) return [];
  const head = rows[h].map(v => norm(String(v)));
  const C = Object.fromEntries(REPLAY_HEADER.map(n => [n, head.indexOf(norm(n))]));
  // Fila de equipo: sin jugador. Sus datos valen para las filas de jugadores que vienen debajo.
  // (Las filas antiguas, con todo repetido en cada jugador, se siguen leyendo igual.)
  let team = {};
  return rows.slice(h + 1).map(r => {
    const raw = name => C[name] < 0 ? '' : String(r[C[name]] ?? '').trim();
    if (!raw('Jugador')) {
      if (raw('Partida') || raw('Equipo')) team = Object.fromEntries(REPLAY_TEAM_COLS.map(c => [c, raw(c)]));
      return null;
    }
    const v = name => raw(name) || team[name] || '';
    const n = name => cellNum(v(name));
    if (!v('Partida')) return null;
    const spells = v('Hechizos').split('+').map(s => fromName(SPELL_ID, s.trim()));
    const [key, sub] = v('Runas').split('·').map(s => fromName(RUNE_ID, s.trim()));
    return {
      id: v('Partida'), date: toIso(v('Fecha')), rival: v('Rival'), type: v('Tipo') || 'Scrim', min: toMin(v('Duración')),
      team: norm(v('Equipo')) === norm(TEAM) ? 'us' : 'them', teamName: v('Equipo'), side: /^r/i.test(v('Lado')) ? '200' : '100',
      win: /^(v|w|gan)/i.test(v('Resultado')), name: v('Jugador'), role: v('Rol').toUpperCase(),
      champ: champName(v('Campeón')) || v('Campeón'), level: n('Nivel'),
      k: n('K'), d: n('M'), a: n('A'), cs: n('CS'), gold: n('Oro'), dmg: n('Daño'), taken: n('Daño recibido'), mitigated: n('Mitigado'),
      vis: n('Visión'), wards: n('Guardianes'), wardsKilled: n('Quitados'), control: n('Control'), turretDmg: n('Daño a torres'),
      cc: n('CC (s)'), dead: n('Muerto (s)'), multi: Math.max(0, MULTI.indexOf(v('Multikill'))),
      spells, keystone: key || '', sub: sub || '', items: itemSlots(v('Objetos') ? v('Objetos').split(',').map(s => fromName(ITEM_ID, s.trim())) : []),
      obj: { towers: n('Torres'), dragons: n('Dragones'), barons: n('Barones'), grubs: n('Larvas'), heralds: n('Heraldos'), inhibs: n('Inhibidores') },
    };
  }).filter(Boolean);
}
// Partidas guardadas con la misma forma que una replay leída del archivo (para dibujar el mismo resumen).
// Encima, lo cambiado en la web (rival, fecha, tipo: filas «Replay» de «Desde la web»; las de «Replays» no se tocan),
// y la serie a la que pertenece: la del mismo día contra el mismo rival
function savedGames() {
  const by = REPLAYS.reduce((m, r) => m.set(r.id, [...(m.get(r.id) || []), r]), new Map());
  const edits = latestOf('Replay');
  return [...by.values()].map(rows => {
    const ours = rows.find(r => r.team === 'us') || rows[0];
    const teams = {};
    rows.forEach(r => { teams[r.side] ||= r.obj; });
    const g = {
      id: ours.id, date: ours.date, rival: ours.rival, type: ours.type, min: ours.min, us: ours.side, win: ours.win, saved: true, teams,
      players: rows.map(r => ({ ...r, team: r.side })),
    };
    g.orig = { rival: g.rival, date: g.date, type: g.type }; g.edits = {};
    edits.filter(w => norm(w.para) === norm(g.id)).forEach(w => {
      if (w.field === 'Rival') { if (w.value) g.rival = knownTeam(w.value); }
      else if (w.field === 'Fecha') { if (toIso(w.value)) g.date = toIso(w.value); }
      else if (w.field === 'Tipo') g.type = compOf(w.value) || 'Scrim';
      else return;
      g.edits[w.field] = w;
    });
    g.serie = SERIES.find(s => s.d === g.date && sameTeam(s.r, g.rival)) || null;
    return g;
  }).sort((a, b) => b.date.localeCompare(a.date));
}
function parseWeb(rows) {
  const h = headerAt(rows, 'id', 'tipo');
  if (h < 0) return [];
  const head = rows[h].map(v => norm(String(v)));
  const at = (r, n) => String(r[head.indexOf(norm(n))] ?? '').trim();
  return rows.slice(h + 1).map(r => ({
    id: at(r, 'ID'), when: at(r, 'Cuándo'), who: at(r, 'Quién'), type: at(r, 'Tipo'),
    para: at(r, 'Para'), date: at(r, 'Fecha'), field: at(r, 'Campo'), value: at(r, 'Valor'),
  })).filter(w => w.id && w.type);
}

/* --- Cambios hechos en la web ---
   Cada cambio es una fila de «Desde la web»: Tipo (qué es), Para y Fecha (cuál), Campo y Valor (el dato nuevo).
   Lo del Excel es la base y no se toca: la web le aplica encima estas filas y, si un dato se ha cambiado
   varias veces, manda la última. Deshacer un cambio = quitar su fila (vuelve lo que hubiera antes). */
const BASE_EVENTS = [...EVENTS];
const BASE_SOLOQ = SOLOQ.players.map(p => ({ main: [...p.main], counters: [...p.counters], note: p.note || '' }));
const BASE_TARGET = SOLOQ.target;
const BASE_SCOUT = SCOUT.map(t => ({ elo: t.elo, bans: [...t.bans], date: t.date, time: t.time }));
const EVENT_KINDS = { 'Entrenamiento': 'train', 'Scrim': 'note', 'Otro': 'note', 'No podemos': 'off' };
const YES = v => /^(s[ií]|1|x)$/i.test(String(v).trim());
const listOf = v => String(v).split(',').map(s => s.trim()).filter(Boolean).map(s => champName(s) || s);
let HIDDEN = [];
// El último cambio de cada dato (por Tipo, Para, Fecha y Campo)
function latestOf(type) {
  const m = new Map();
  WEB.filter(w => w.type === type).forEach(w => m.set([norm(w.para), toIso(w.date) || norm(w.date), w.field].join('|'), w));
  return [...m.values()];
}
// El mismo equipo aunque esté escrito de otra forma («R. Wolvs» = «Red Wolves»; ver scripts/teams.mjs)
const sameItem = (w, name, iso) => sameTeam(w.para, name) && (toIso(w.date) || '') === (iso || '');
const rowsFor = (type, name, iso) => WEB.filter(w => w.type === type && sameItem(w, name, iso));
// Lo escrito en la web, con el nombre que ya usa la página para ese equipo
const knownTeam = r => [...BASE_SERIES.map(s => s.r), ...SCOUT.map(t => t.name), ...OPGG.map(t => t.name), ...EVENTS.map(e => e.rival)].find(n => n && sameTeam(n, r)) || r;

function applySeries() {
  const flagOf = r => BASE_SERIES.find(s => sameTeam(s.r, r) && s.c)?.c || '';
  // Series nuevas apuntadas en la web (si el coach la apunta también en el Excel, aunque la escriba de otra forma, manda la suya)
  const extra = WEB.filter(w => w.type === 'Resultado').map(w => {
    const m = w.value.match(/^(\d+)\s*-\s*(\d+)$/), d = toIso(w.date);
    if (!m || !d || !w.para) return null;
    const [f, tipo] = w.field.includes('|') ? w.field.split('|') : [(w.field.match(/BO\d/i) || [''])[0], (w.field.match(/LKK|ACE/i) || [''])[0]];
    const comp = compOf(tipo);
    return { d, r: knownTeam(w.para), c: flagOf(w.para) || (comp === 'LKK' || comp === 'ACE' ? 'ES' : ''), f: fmtOf(f), us: +m[1], them: +m[2], comp, web: w };
  }).filter(s => s && !BASE_SERIES.some(b => b.d === s.d && sameTeam(b.r, s.r)));
  const edits = latestOf('Serie');
  HIDDEN = [];
  const out = [];
  [...BASE_SERIES, ...extra].forEach(base => {
    const s = { ...base, key: { d: base.d, r: base.r } };
    const mine = edits.filter(w => sameItem(w, base.r, base.d));
    if (mine.length) {
      s.orig = base; s.edits = {};
      mine.forEach(w => {
        const v = w.value;
        if (w.field === 'Fecha') { if (toIso(v)) s.d = toIso(v); }
        else if (w.field === 'Rival') { if (v) s.r = v; }
        else if (w.field === 'Formato') s.f = fmtOf(v);
        else if (w.field === 'Resultado') { const m = v.match(/^(\d+)\s*-\s*(\d+)$/); if (m) { s.us = +m[1]; s.them = +m[2]; } }
        else if (w.field === 'Tipo') s.comp = compOf(v);
        else if (w.field === 'Nota') s.note = v;
        else if (w.field !== 'Borrar') return;
        s.edits[w.field] = w;
      });
      if (s.r !== base.r) s.c = flagOf(s.r) || base.c;
    }
    (s.edits?.Borrar && YES(s.edits.Borrar.value) ? HIDDEN : out).push(s);
  });
  SERIES.splice(0, SERIES.length, ...out);
}

function applyEvents() {
  const added = WEB.filter(w => w.type === 'Evento' && EVENT_KINDS[w.field] && toIso(w.date))
    .map(w => ({ date: toIso(w.date), time: w.value, kind: EVENT_KINDS[w.field], title: w.para, web: w }));
  const edits = latestOf('Evento').filter(w => !EVENT_KINDS[w.field]);
  const out = [];
  [...BASE_EVENTS, ...added].forEach(base => {
    const name = base.rival || base.title;
    const e = { ...base, key: { d: base.date, t: name } };
    const mine = edits.filter(w => sameItem(w, name, base.date));
    if (mine.length) {
      e.orig = base; e.edits = {};
      mine.forEach(w => {
        if (w.field === 'Fecha') { if (toIso(w.value)) e.date = toIso(w.value); }
        else if (w.field === 'Hora') e.time = w.value;
        else if (w.field !== 'Borrar') return;
        e.edits[w.field] = w;
      });
    }
    if (!(e.edits?.Borrar && YES(e.edits.Borrar.value))) out.push(e);
  });
  EVENTS.splice(0, EVENTS.length, ...out);
}

function applySoloq() {
  const edits = latestOf('SoloQ');
  SOLOQ.players.forEach((p, i) => {
    const b = BASE_SOLOQ[i] || { main: [], counters: [], note: '' };
    Object.assign(p, { main: b.main, counters: b.counters, note: b.note, edits: {} });
    edits.filter(w => norm(w.para) === norm(p.name)).forEach(w => {
      if (w.field === 'Principales') p.main = listOf(w.value);
      else if (w.field === 'Counters') p.counters = listOf(w.value);
      else if (w.field === 'Nota') p.note = w.value;
      else return;
      p.edits[w.field] = w;
    });
  });
  const t = edits.find(w => norm(w.para) === 'equipo' && w.field === 'Objetivo');
  SOLOQ.target = t ? (parseInt(t.value, 10) || null) : BASE_TARGET;
  SOLOQ.targetEdit = t || null;
}

function applyScout() {
  const edits = latestOf('Rival');
  SCOUT.forEach((t, i) => {
    Object.assign(t, BASE_SCOUT[i], { edits: {} });
    edits.filter(w => sameTeam(w.para, t.name)).forEach(w => {
      if (w.field === 'Elo medio') t.elo = w.value;
      else if (w.field === 'Bans') t.bans = listOf(w.value);
      else if (w.field === 'Fecha') { if (toIso(w.value)) t.date = toIso(w.value); }
      else if (w.field === 'Hora') t.time = w.value;
      else return;
      t.edits[w.field] = w;
    });
    // Apuntes de scouting: se suman a la ficha
    t.web = WEB.filter(x => x.type === 'Scouting' && sameTeam(x.para, t.name));
  });
}

// Junta lo apuntado en la web con lo del Excel
function applyWeb() {
  applySeries();
  applyEvents();
  applySoloq();
  applyScout();
  // Disponibilidad: el último cambio de cada uno para la semana que marca el Excel
  AVAIL.people.forEach((p, i) => {
    const w = WEB.filter(x => x.type === 'Disponibilidad' && norm(x.para) === norm(p[0]) && x.field === AVAIL.week).pop();
    const grid = w ? w.value.split('/') : null;
    const ok = grid && grid.length === AVAIL.hours.length && grid.every(s => /^[gry-]{7}$/.test(s));
    p[1] = ok ? grid : BASE_AVAIL[i];
    p[2] = ok ? w : null;
  });
}
function loadWeb(tabs) {
  REPLAYS = parseReplays(tabs?.[REPLAY_TAB] || []);
  WEB = parseWeb(tabs?.[WEB_TAB] || []);
  applyWeb();
}
loadWeb(D.SHEET_WEB);

async function bridge(action, extra = {}) {
  if (!BRIDGE) throw new Error('la web aún no está conectada con el Excel');
  const res = await fetch(BRIDGE.url, { method: 'POST', body: JSON.stringify({ token: BRIDGE.token, action, ...extra }) });
  if (!res.ok) throw new Error(`el puente ha respondido ${res.status}`);
  const j = await res.json();
  if (j.error) throw new Error(j.error);
  live.version = j.version || 1; // el puente antiguo no dice su versión
  live.readAt = new Date();
  loadWeb(j.tabs);
  return j;
}
// Al abrir, se leen al momento las pestañas de la web (lo apuntado hace un minuto ya sale)
if (BRIDGE) bridge('read').then(() => { rerender(); drawTools(); }, () => {});

function toast(msg, bad = false) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.className = 'toast show' + (bad ? ' bad' : '');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => { el.className = 'toast'; }, bad ? 7000 : 2500);
}
async function save(action, extra, okMsg) {
  if (live.busy) return false;
  live.busy = true;
  toast('Guardando…');
  try { await bridge(action, extra); toast(okMsg); return true; }
  catch (e) { toast('No se ha podido guardar: ' + e.message, true); return false; }
  finally { live.busy = false; rerender(); drawTools(); if (EDITOR?.history) drawEditor(); }
}
// Quitar varias filas (el puente quita de una en una)
async function removeRows(rows, okMsg) {
  if (live.busy || !rows.length) return false;
  live.busy = true;
  toast('Guardando…');
  try { for (const w of rows) await bridge('remove', { tab: WEB_TAB, id: w.id }); toast(okMsg); return true; }
  catch (e) { toast('No se ha podido guardar: ' + e.message, true); return false; }
  finally { live.busy = false; rerender(); drawTools(); if (EDITOR?.history) drawEditor(); }
}
const who = () => localStorage.getItem(WHO_KEY) || '';
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const nowText = () => new Date().toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const webRow = (type, para, fecha, campo, valor) => [uid(), nowText(), who(), type, para, fecha, campo, valor];
const addWeb = (row, okMsg) => save('append', { tab: WEB_TAB, rows: [row] }, okMsg);
const canEdit = () => !!BRIDGE;

/* --- piezas de interfaz que usan las vistas --- */
const whoPicker = () => `<label class="who-pick">¿Quién eres?<select class="search" data-who>${['', ...WHO_OPTIONS].map(n => `<option value="${esc(n)}"${n === who() ? ' selected' : ''}>${n ? esc(n) : 'Elige'}</option>`).join('')}</select></label>`;
const noBridge = () => '<p class="note">Para guardar desde la web falta conectar el puente con el Excel (ver README).</p>';
const webTitle = w => `${w.who || 'Alguien'} · ${w.when}`;
const webBadge = (w, label = 'web') => `<span class="chip web" title="Cambiado en la web por ${esc(webTitle(w))}. El Excel sigue igual.">${esc(label)}${w.who ? ' · ' + esc(w.who) : ''}</span>`;
// Marca de «cambiado en la web» de un elemento con varios cambios: la del más reciente
const editBadge = edits => { const list = Object.values(edits || {}); return list.length ? webBadge(list.sort((a, b) => WEB.indexOf(a) - WEB.indexOf(b)).pop()) : ''; };
const rmWeb = w => BRIDGE ? `<button class="x" data-act="rmweb" data-id="${esc(w.id)}" title="Quitar este apunte" aria-label="Quitar">×</button>` : '';
const pencil = (act, attrs = '', label = 'Cambiar') => canEdit() ? `<button class="pen" data-act="${act}" ${attrs} title="${label}" aria-label="${label}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg></button>` : '';
const teamList = () => `<datalist id="team-list">${[...new Set([...SERIES.map(s => s.r), ...EVENTS.filter(e => e.rival).map(e => e.rival), ...SCOUT.map(t => t.name)])].sort().map(t => `<option value="${esc(t)}">`).join('')}</datalist>`;
const champList = () => `<datalist id="champ-list">${CHAMPIONS.map(c => `<option value="${esc(c)}">`).join('')}</datalist>`;

// De dónde sale lo que se ve en cada sección
const SOURCES = {
  inicio: { '': ['Calendario', 'LKK'] },
  partidos: { series: ['Calendario'], replays: [] },
  rivales: { '': ['Rival ACE', 'Rival LKK', 'Scrims', 'Calendario'] },
  jugadores: { fichas: ['Matchups', 'Tier Players'], lkk: ['Karkup', 'Tier Players', 'LKK'], soloq: ['Soloq'] },
  campeones: { nuestros: ['Datos Scrims', 'Datos Ligas', 'Matchups'], meta: ['Meta Comp'] },
  disponibilidad: { '': ['Horarios semanales'] },
};
const EDITABLE = { inicio: 'resultados y calendario', partidos: 'las series', rivales: 'las fichas y los apuntes', jugadores: 'lo de SoloQ', disponibilidad: 'la disponibilidad de cada uno' };
const readTime = d => d.toLocaleString('es-ES', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
function sourceLine(top, sub) {
  const map = SOURCES[top] || {};
  const tabs = map[sub] || map[Object.keys(map)[0]] || [];
  const parts = [];
  if (tabs.length) parts.push(`<span class="src excel" title="Lo apunta el coach en el Excel. Se vuelve a leer cada media hora.">Excel</span> ${tabs.map(esc).join(', ')} <span class="muted">· leído <span data-read>${esc(readTime(lastRead()))}</span></span>`);
  if (top === 'jugadores' && sub === 'soloq' && SOLOQ.source === 'riot') parts.push('<span class="src riot" title="Partidas y ligas de la API de Riot, cada media hora">Riot</span> partidas y liga');
  if (top === 'rivales' && [...SCOUT, ...OPGG].some(t => t.riot)) parts.push('<span class="src riot" title="Con el enlace de op.gg de cada ficha: liga y ranked del último mes, de la API de Riot, cada media hora">Riot</span> liga y ranked de sus jugadores');
  if (top === 'partidos' && sub === 'replays') parts.push(`<span class="src web">Web</span> pestaña «${REPLAY_TAB}», al momento`);
  const n = WEB.length;
  if (BRIDGE && (EDITABLE[top] || n)) parts.push(`<button class="linkish" data-act="history"><span class="src web">Web</span> ${n ? `${n} cambio${n === 1 ? '' : 's'} hecho${n === 1 ? '' : 's'} aquí` : 'cambios hechos aquí'}</button>`);
  return parts.length ? `<p class="sources">${parts.join('<span class="sep">·</span>')}</p>` : '';
}

/* --- panel de edición: el mismo para todo --- */
let EDITOR = null;
function dialog() { return document.getElementById('editor'); }
function openEditor(cfg) {
  if (!BRIDGE) { toast('Para cambiar datos desde la web falta conectar el puente con el Excel', true); return; }
  openSheet(cfg);
}
// El mismo panel, para ver cosas (la ficha de un campeón): no hace falta el puente
function openSheet(cfg) {
  EDITOR = cfg;
  drawEditor();
  const d = dialog();
  if (d && !d.open) d.showModal();
  d?.querySelector('.ed-body')?.scrollTo(0, 0);
}
function closeEditor() { EDITOR = null; const d = dialog(); if (d?.open) d.close(); }
function edField(f) {
  const id = 'ed-' + norm(f.name);
  const val = String(f.value ?? '');
  const origText = f.orig == null ? null : String(f.orig);
  const changed = origText != null && origText !== val;
  let input;
  if (f.type === 'select') input = `<select id="${id}" name="${esc(f.name)}" class="search">${f.options.map(o => { const [v, l] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(v)}"${v === val ? ' selected' : ''}>${esc(l)}</option>`; }).join('')}</select>`;
  else if (f.type === 'textarea') input = `<textarea id="${id}" name="${esc(f.name)}" class="search" rows="3" placeholder="${esc(f.placeholder || '')}">${esc(val)}</textarea>`;
  else if (f.type === 'score') {
    const [a, b] = val.split('-');
    const opts = sel => [0, 1, 2, 3, 4, 5].map(i => `<option${String(i) === sel ? ' selected' : ''}>${i}</option>`).join('');
    input = `<div class="score-in"><select id="${id}" name="${esc(f.name)}_a" class="search" aria-label="Nosotros">${opts(a)}</select><span>-</span><select name="${esc(f.name)}_b" class="search" aria-label="Ellos">${opts(b)}</select><small class="muted">nosotros - ellos</small></div>`;
  } else {
    const list = f.suggest ? id + '-list' : f.list;
    input = `<input id="${id}" name="${esc(f.name)}" class="search" type="${f.type || 'text'}" value="${esc(val)}"${list ? ` list="${list}"` : ''}${f.required ? ' required' : ''} placeholder="${esc(f.placeholder || '')}" autocomplete="off">`;
    if (f.suggest) input += `<datalist id="${list}">${f.suggest.map(o => `<option value="${esc(o)}">`).join('')}</datalist>
      <div class="ed-sugg">${f.suggest.map(o => `<button type="button" data-act="edsugg" data-for="${id}" data-v="${esc(o)}" aria-pressed="${o.toLowerCase() === val.toLowerCase()}">${esc(o)}</button>`).join('')}</div>`;
  }
  return `<div class="ed-field${changed ? ' changed' : ''}"><label for="${id}">${esc(f.label || f.name)}</label>${input}
    ${f.hint ? `<small class="muted">${esc(f.hint)}</small>` : ''}${changed ? `<small class="orig">En el Excel: ${esc(f.origLabel ?? (origText || 'vacío'))}</small>` : ''}</div>`;
}
function drawEditor() {
  const d = dialog();
  if (!d || !EDITOR) return;
  const c = EDITOR.history ? historyView() : EDITOR;
  const me = who();
  const body = c.html || `${c.fields.map(edField).join('')}${c.note ? `<p class="note">${c.note}</p>` : ''}`;
  const foot = c.fields ? `<footer>${me ? `<span class="note">Se guarda como <b>${esc(me)}</b> · <button type="button" class="linkish" data-act="whoreset">no soy yo</button></span>` : whoPicker()}
      <div class="ed-actions">${c.remove ? `<button type="button" class="ghost danger" data-act="edremove">${esc(c.remove.label)}</button>` : ''}${c.restore?.length ? `<button type="button" class="ghost" data-act="edrestore">Volver a lo del Excel</button>` : ''}<button class="go-btn"${live.busy ? ' disabled' : ''}>${esc(c.saveLabel || 'Guardar')}</button></div></footer>` : '';
  d.innerHTML = `<form class="ed" data-form="editor" novalidate>
    <header><div><span class="eyebrow">${c.kicker || ''}</span><h2>${esc(c.title)}</h2></div><div class="ed-hbtns">${c.link ? `<button type="button" class="ghost ed-link" data-act="copylink" data-link="${esc(c.link)}">Copiar enlace</button>` : ''}<button type="button" class="x" data-act="edclose" aria-label="Cerrar">×</button></div></header>
    <div class="ed-body">${body}</div>${foot}</form>${teamList()}${champList()}`;
}
async function submitEditor(form) {
  const c = EDITOR;
  if (!c?.fields) return;
  if (!who()) { toast('Elige antes quién eres', true); form.querySelector('[data-who]')?.focus(); return; }
  const fd = new FormData(form), v = {};
  c.fields.forEach(f => { v[f.name] = f.type === 'score' ? `${fd.get(f.name + '_a')}-${fd.get(f.name + '_b')}` : String(fd.get(f.name) ?? '').trim(); });
  const err = c.check?.(v);
  if (err) { toast(err, true); return; }
  const changed = c.fields.filter(f => v[f.name] !== String(f.value ?? ''));
  const rows = c.rows(v, changed);
  if (!rows.length) { closeEditor(); toast('No había nada que cambiar'); return; }
  if (await save('append', { tab: WEB_TAB, rows }, c.ok || 'Guardado ✓')) closeEditor();
}

/* --- qué se puede cambiar y cómo se guarda --- */
// Tipo y formato de una serie: los de siempre y cualquiera que se escriba (una copa, un torneo, «Fearless BO3»…)
// (con `function`, no `const`: applySeries los usa al arrancar, antes de llegar a esta línea)
function isScrim(v) { return !String(v || '').trim() || /^scrims?$/i.test(String(v).trim()); }
function compOf(v) { const t = String(v || '').trim(); return isScrim(t) ? null : /^(lkk|ace)$/i.test(t) ? t.toUpperCase() : t; }
function fmtOf(v) { const t = String(v || '').trim(); return /^bo\s*\d+$/i.test(t) ? t.replace(/\s/g, '').toUpperCase() : t; }
const byUse = list => { const n = new Map(); list.filter(Boolean).forEach(x => n.set(x, (n.get(x) || 0) + 1)); return [...n].sort((a, b) => b[1] - a[1]).map(x => x[0]); };
const TYPES = () => [...new Set(['Scrim', 'LKK', 'ACE', ...byUse([...BASE_SERIES, ...SERIES].map(s => s.comp))])];
const FORMATS = () => [...new Set(['BO1', 'BO2', 'BO3', 'BO5', ...byUse([...BASE_SERIES, ...SERIES].map(s => s.f))])];
const showDate = iso => iso ? toDmy(iso) : '';
// Serie: `s` una de SERIES, o nada para apuntar una nueva (con `pre` para rellenar fecha, rival y tipo)
function serieEditor(s, pre = {}) {
  const o = s?.orig || s;
  const isNew = !s;
  const fromWeb = s?.web;
  const all = s ? rowsFor('Serie', s.key.r, s.key.d) : [];
  return {
    kicker: isNew ? 'Nueva serie' : fromWeb ? 'Serie apuntada en la web' : 'Serie del Excel · Calendario',
    title: isNew ? (pre.r ? `Resultado contra ${pre.r}` : 'Apuntar una serie') : `${s.r} · ${fmtShort(s.d)}`,
    fields: [
      { name: 'Fecha', type: 'date', value: s?.d || pre.d || isoOf(TODAY), orig: s && !fromWeb ? o.d : null, origLabel: s && showDate(o.d) },
      { name: 'Rival', value: s?.r || pre.r || '', list: 'team-list', required: true, placeholder: 'Nombre del equipo', orig: s && !fromWeb ? o.r : null },
      { name: 'Tipo', suggest: TYPES(), value: s?.comp || pre.comp || 'Scrim', orig: s && !fromWeb ? (o.comp || 'Scrim') : null, placeholder: 'Scrim, LKK, ACE…',
        hint: 'Elige uno o escribe otro (una copa, un torneo…). Todo lo que no sea «Scrim» cuenta como competición.' },
      { name: 'Formato', suggest: FORMATS(), value: s?.f || (pre.comp ? 'BO3' : 'BO1'), orig: s && !fromWeb ? (o.f || '') : null, placeholder: 'BO1, BO3, Fearless BO3…' },
      { name: 'Resultado', type: 'score', value: s ? `${s.us}-${s.them}` : pre.comp ? '2-0' : '1-0', orig: s && !fromWeb ? `${o.us}-${o.them}` : null },
      { name: 'Nota', type: 'textarea', value: s?.note || '', orig: s && !fromWeb ? (o.note || '') : null, placeholder: 'Opcional' },
    ],
    note: isNew ? 'Se guarda aparte, en la pestaña «Desde la web». Si el coach la apunta también en el Calendario, se queda la suya.'
      : fromWeb ? 'Apuntada desde la web: no está en el Calendario del Excel.'
      : 'Lo que cambies se guarda aparte, en «Desde la web»: el Calendario del Excel no se toca.',
    check: v => !toIso(v.Fecha) ? 'Falta la fecha' : !v.Rival ? 'Falta el rival' : '',
    rows: (v, changed) => {
      const tipo = compOf(v.Tipo) || 'Scrim';
      if (isNew) {
        const r = [webRow('Resultado', v.Rival, toDmy(v.Fecha), `${fmtOf(v.Formato)} | ${tipo}`, v.Resultado)];
        if (v.Nota) r.push(webRow('Serie', v.Rival, toDmy(v.Fecha), 'Nota', v.Nota));
        return r;
      }
      return changed.map(f => webRow('Serie', s.key.r, toDmy(s.key.d), f.name, f.name === 'Fecha' ? toDmy(v.Fecha) : f.name === 'Tipo' ? tipo : f.name === 'Formato' ? fmtOf(v.Formato) : v[f.name]));
    },
    ok: isNew ? 'Serie apuntada ✓' : 'Serie cambiada ✓',
    remove: isNew ? null : { label: 'Quitar esta serie', run: () => fromWeb
      ? removeRows([fromWeb, ...all], 'Serie quitada ✓')
      : save('append', { tab: WEB_TAB, rows: [webRow('Serie', s.key.r, toDmy(s.key.d), 'Borrar', 'Sí')] }, 'Serie quitada ✓ (en el Excel sigue)') },
    restore: fromWeb ? null : all,
  };
}
// Calendario: `e` uno de EVENTS, o nada para añadir (con `pre.d` para el día)
function eventEditor(e, pre = {}) {
  if (!e) return {
    kicker: 'Calendario', title: 'Añadir al calendario',
    fields: [
      { name: 'Fecha', type: 'date', value: pre.d || isoOf(TODAY) },
      { name: 'Qué', type: 'select', options: Object.keys(EVENT_KINDS), value: EVENT_KINDS[pre.k] ? pre.k : 'Entrenamiento' },
      { name: 'Texto', value: '', placeholder: 'Opcional: «vs Team X», «Revisión de VOD»…', list: 'team-list' },
      { name: 'Hora', type: 'time', value: /^\d{2}:\d{2}$/.test(pre.h || '') ? pre.h : '' },
    ],
    note: 'Se guarda aparte, en la pestaña «Desde la web»: el Calendario del Excel no se toca.',
    check: v => !toIso(v.Fecha) ? 'Falta la fecha' : v['Qué'] === 'Otro' && !v.Texto ? 'Escribe qué es' : '',
    rows: v => {
      const k = v['Qué'];
      const title = k === 'Otro' ? v.Texto : v.Texto ? `${k} ${v.Texto}` : k;
      return [webRow('Evento', title, toDmy(v.Fecha), k, v.Hora)];
    },
    ok: 'Añadido al calendario ✓',
  };
  const o = e.orig || e;
  const name = e.rival || e.title;
  const all = rowsFor('Evento', e.key.t, e.key.d).filter(w => !EVENT_KINDS[w.field]);
  return {
    kicker: e.web ? 'Apuntado en la web' : e.kind === 'match' ? `Partido oficial · ${esc(e.comp || '')} ${esc(e.round || '')}` : 'Calendario del Excel',
    title: name,
    fields: [
      { name: 'Fecha', type: 'date', value: e.date, orig: e.web ? null : o.date, origLabel: showDate(o.date) },
      { name: 'Hora', type: 'time', value: /^\d{1,2}:\d{2}$/.test(e.time || '') ? e.time.padStart(5, '0') : '', orig: e.web ? null : (o.time || '').padStart(o.time ? 5 : 0, '0'), hint: e.time && !/^\d{1,2}:\d{2}$/.test(e.time) ? `Ahora: ${e.time}` : '' },
    ],
    note: e.web ? '' : 'Lo que cambies se guarda aparte, en «Desde la web»: el Calendario del Excel no se toca.',
    rows: (v, changed) => changed.map(f => webRow('Evento', e.key.t, toDmy(e.key.d), f.name, f.name === 'Fecha' ? toDmy(v.Fecha) : v.Hora)),
    ok: 'Calendario cambiado ✓',
    remove: { label: 'Quitar del calendario', run: () => e.web
      ? removeRows([e.web, ...all], 'Quitado ✓')
      : save('append', { tab: WEB_TAB, rows: [webRow('Evento', e.key.t, toDmy(e.key.d), 'Borrar', 'Sí')] }, 'Quitado del calendario ✓ (en el Excel sigue)') },
    restore: e.web ? null : all,
  };
}
// Partida guardada: rival, fecha y tipo. Con el mismo rival y día que una serie, se junta con ella
function replayEditor(g) {
  const all = WEB.filter(w => w.type === 'Replay' && norm(w.para) === norm(g.id));
  const day = [...new Set(SERIES.filter(s => s.d === g.date).map(s => s.r))];
  return {
    kicker: 'Partida guardada · Replays', title: `${g.rival || 'Rival sin poner'} · ${fmtShort(g.date)}`,
    fields: [
      { name: 'Rival', value: g.rival, required: true, placeholder: 'Nombre del equipo', orig: g.orig.rival,
        ...(day.length ? { suggest: day, hint: 'Arriba, los rivales de las series de ese día: elige uno para juntar la partida con su serie.' }
          : { list: 'team-list', hint: 'Ese día no hay ninguna serie apuntada. Con el mismo rival y día que una serie, la partida se junta con ella.' }) },
      { name: 'Fecha', type: 'date', value: g.date, orig: g.orig.date, origLabel: showDate(g.orig.date) },
      { name: 'Tipo', suggest: TYPES(), value: g.type, orig: g.orig.type, placeholder: 'Scrim, LKK, ACE…' },
    ],
    note: 'Se guarda aparte, en la pestaña «Desde la web»: las filas de la partida en «Replays» no se tocan.',
    check: v => !v.Rival ? 'Pon el rival' : !toIso(v.Fecha) ? 'Falta la fecha' : '',
    rows: (v, changed) => changed.map(f => webRow('Replay', g.id, '', f.name, f.name === 'Fecha' ? toDmy(v.Fecha) : v[f.name])),
    ok: 'Partida cambiada ✓',
    restore: all,
  };
}
function soloqEditor(i) {
  const p = SOLOQ.players[i], b = BASE_SOLOQ[i] || { main: [], counters: [], note: '' };
  return {
    kicker: `SoloQ · ${ROLES[p.role] || ''}`, title: p.name,
    fields: [
      { name: 'Principales', value: p.main.join(', '), orig: b.main.join(', '), list: 'champ-list', hint: 'Campeones separados por comas' },
      { name: 'Counters', value: p.counters.join(', '), orig: b.counters.join(', '), list: 'champ-list', hint: 'Campeones separados por comas' },
      { name: 'Nota', type: 'textarea', value: p.note || '', orig: b.note },
    ],
    note: 'Las partidas y la liga salen solas de Riot. Esto se guarda aparte, en «Desde la web»: la pestaña Soloq del Excel no se toca.',
    rows: (v, changed) => changed.map(f => webRow('SoloQ', p.name, '', f.name, f.name === 'Nota' ? v.Nota : listOf(v[f.name]).join(', '))),
    ok: `SoloQ de ${p.name} cambiado ✓`,
    restore: WEB.filter(w => w.type === 'SoloQ' && norm(w.para) === norm(p.name)),
  };
}
function targetEditor() {
  return {
    kicker: 'SoloQ', title: 'Objetivo de partidas por semana',
    fields: [{ name: 'Objetivo', type: 'number', value: SOLOQ.target ?? '', orig: BASE_TARGET ?? '' }],
    check: v => v.Objetivo && !(+v.Objetivo > 0) ? 'Pon un número' : '',
    rows: (v, changed) => changed.map(() => webRow('SoloQ', 'Equipo', '', 'Objetivo', v.Objetivo)),
    ok: 'Objetivo cambiado ✓',
    restore: WEB.filter(w => w.type === 'SoloQ' && norm(w.para) === 'equipo'),
  };
}
function rivalEditor(i) {
  const t = SCOUT[i], b = BASE_SCOUT[i];
  return {
    kicker: `Ficha de rival · ${esc(t.ctx)}`, title: t.name,
    fields: [
      { name: 'Fecha', type: 'date', value: t.date || '', orig: b.date || '', origLabel: showDate(b.date) },
      { name: 'Hora', value: t.time || '', orig: b.time || '', placeholder: '20:00' },
      { name: 'Elo medio', value: t.elo || '', orig: b.elo || '' },
      { name: 'Bans', value: t.bans.join(', '), orig: b.bans.join(', '), list: 'champ-list', hint: 'Campeones separados por comas' },
    ],
    note: 'Se guarda aparte, en «Desde la web»: la ficha del Excel no se toca. Para apuntar picks o notas, usa «+ Apunte».',
    rows: (v, changed) => changed.map(f => webRow('Rival', t.name, '', f.name, f.name === 'Fecha' ? (v.Fecha ? toDmy(v.Fecha) : '') : f.name === 'Bans' ? listOf(v.Bans).join(', ') : v[f.name])),
    ok: 'Ficha cambiada ✓',
    restore: WEB.filter(w => w.type === 'Rival' && sameTeam(w.para, t.name)),
  };
}
const SCOUT_FIELDS = ['Nota', 'Ban', 'Pick TOP', 'Pick JNG', 'Pick MID', 'Pick ADC', 'Pick SUP'];
function noteEditor(rival = '') {
  return {
    kicker: 'Apunte de scouting', title: rival || 'Apunte sobre un rival',
    fields: [
      ...(rival ? [] : [{ name: 'Rival', value: '', list: 'team-list', required: true, placeholder: 'Nombre del equipo' }]),
      { name: 'Qué', type: 'select', options: SCOUT_FIELDS, value: 'Nota' },
      { name: 'Apunte', value: '', list: 'champ-list', placeholder: 'Campeón o nota', required: true },
    ],
    note: 'Se suma a la ficha. Se guarda en «Desde la web».',
    check: v => !v.Apunte ? 'Escribe el apunte' : !rival && !v.Rival ? 'Falta el rival' : '',
    rows: v => [webRow('Scouting', rival || v.Rival, '', v['Qué'], v['Qué'] === 'Nota' ? v.Apunte : (champName(v.Apunte) || v.Apunte))],
    ok: 'Apunte guardado ✓',
  };
}

// Apuntes de scouting de un rival (los de la web), con su botón para añadir más
function webNotes(list) {
  if (!list.length) return '';
  return `<ul class="web-notes">${list.map(w => {
    const isChamp = w.field !== 'Nota' && champName(w.value);
    return `<li><span class="eyebrow">${esc(w.field)}</span> ${isChamp ? champ(champName(w.value)) : esc(w.value)} ${webBadge(w)} ${rmWeb(w)}</li>`;
  }).join('')}</ul>`;
}
function scoutWebBlock(t) {
  const notes = webNotes(t.web || []);
  return notes ? `<div class="web-block"><span class="eyebrow">Apuntes del equipo</span>${notes}</div>` : '';
}
function otherScoutPanel() {
  const others = WEB.filter(w => w.type === 'Scouting' && ![...SCOUT, ...OPGG].some(t => sameTeam(t.name, w.para)));
  if (!others.length) return ''; // el botón para apuntar de otro rival va en «Contra quién hemos jugado»
  const byRival = others.reduce((m, w) => m.set(w.para, [...(m.get(w.para) || []), w]), new Map());
  return `<section class="panel"><div class="panel-head"><h2>Apuntes de otros rivales</h2>${BRIDGE ? '<button class="ghost" data-act="addnote">+ Apunte</button>' : ''}</div>
    ${byRival.size ? [...byRival].map(([r, list]) => `<div class="web-block"><h3>${esc(r)}</h3>${webNotes(list)}</div>`).join('') : '<p class="note">De equipos que aún no tienen ficha en el Excel.</p>'}</section>`;
}

/* --- cuadro de playoffs de la LKK (doble eliminación, 6 equipos) ---
   El cuadro es siempre el mismo. Los equipos de cada seed y los mapas de cada partido salen de la pestaña
   «Playoffs LKK» del Excel; lo que se cambie desde la web («Desde la web», tipo «Cuadro»: «Seed 3 · Equipo · <equipo>»
   y «W1 · Resultado · 2-1») va por encima. Un seed aún sin decidir lleva sus candidatos separados por «/». */
const BRACKET = [
  { id: 'W1', side: 'W', col: 0, bo: 3, a: { seed: 3 }, b: { seed: 6 } },
  { id: 'W2', side: 'W', col: 0, bo: 3, a: { seed: 4 }, b: { seed: 5 } },
  { id: 'W3', side: 'W', col: 1, bo: 3, a: { seed: 2 }, b: { win: 'W1' } },
  { id: 'W4', side: 'W', col: 1, bo: 3, a: { seed: 1 }, b: { win: 'W2' } },
  { id: 'W5', side: 'W', col: 2, bo: 5, a: { win: 'W3' }, b: { win: 'W4' } },
  { id: 'L1', side: 'L', col: 0, bo: 3, a: { lose: 'W1' }, b: { lose: 'W4' } },
  { id: 'L2', side: 'L', col: 0, bo: 3, a: { lose: 'W2' }, b: { lose: 'W3' } },
  { id: 'L3', side: 'L', col: 1, bo: 3, a: { win: 'L1' }, b: { win: 'L2' } },
  { id: 'L4', side: 'L', col: 2, bo: 5, a: { win: 'L3' }, b: { lose: 'W5' } },
  { id: 'GF', side: 'F', col: 0, bo: 5, a: { win: 'W5' }, b: { win: 'L4' } },
];
const BRACKET_COLS = {
  W: ['Semana 1 · Primera ronda', 'Semana 2 · Semifinales', 'Semana 4 · Final'],
  L: ['Semana 3 · Primera ronda', 'Semana 4 · Segunda ronda', 'Semana 5 · Final'],
  F: ['Semana 6'],
};
// Adónde va el ganador y el perdedor de cada partido
const bracketNext = (id, how) => BRACKET.find(m => m.a[how] === id || m.b[how] === id)?.id || '';
function bracketData() {
  const base = D.PLAYOFFS, rows = latestOf('Cuadro');
  if (!base && !rows.length) return null;
  const val = (para, field, excel = '') => { const w = rows.find(x => norm(x.para) === norm(para) && x.field === field); return (w ? w.value : excel || '').trim(); };
  const seeds = [1, 2, 3, 4, 5, 6].map(n => {
    const v = val(`Seed ${n}`, 'Equipo', base?.seeds?.[n - 1]);
    const cands = v.includes('/') ? v.split('/').map(x => x.trim()).filter(Boolean) : [];
    return { n, team: cands.length ? '' : knownTeam(v), cands, raw: v };
  });
  const done = new Map();
  const slot = s => {
    if (s.seed) { const x = seeds[s.seed - 1]; return { team: x.team, seed: s.seed, cands: x.cands, label: x.team ? '' : `Seed ${s.seed} · pendiente` }; }
    const [how, id] = s.win ? ['win', s.win] : ['lose', s.lose];
    const r = done.get(id);
    const team = r?.[how === 'win' ? 'winner' : 'loser'] || '';
    return { team, label: team ? '' : `${how === 'win' ? 'Ganador' : 'Perdedor'} de ${id}` };
  };
  const matches = BRACKET.map(m => {
    const A = slot(m.a), B = slot(m.b);
    const sc = val(m.id, 'Resultado', base?.results?.[m.id]).match(/^(\d+)\s*-\s*(\d+)$/);
    const need = Math.floor(m.bo / 2) + 1;
    const r = { ...m, A, B, score: sc ? [+sc[1], +sc[2]] : null, winner: '', loser: '' };
    if (r.score && A.team && B.team && Math.max(...r.score) >= need && r.score[0] !== r.score[1]) {
      const aWon = r.score[0] > r.score[1];
      r.winner = aWon ? A.team : B.team; r.loser = aWon ? B.team : A.team;
    }
    r.nextWin = bracketNext(m.id, 'win'); r.nextLose = bracketNext(m.id, 'lose');
    done.set(m.id, r);
    return r;
  });
  return { seeds, matches };
}
function bracketSeedsEditor() {
  const bk = bracketData();
  return {
    kicker: 'LKK · playoffs', title: 'Equipos del cuadro',
    fields: [1, 2, 3, 4, 5, 6].map(n => ({ name: `Seed ${n}`, label: `${n}.º`, value: bk?.seeds[n - 1].raw || '', orig: D.PLAYOFFS?.seeds?.[n - 1] || '', list: 'team-list',
      placeholder: 'Equipo', ...(n === 6 ? { hint: 'Si aún no se sabe, pon los candidatos separados con «/» (por ejemplo «Equipo A / Equipo B»).' } : {}) })),
    note: 'Se guarda aparte, en «Desde la web»: la pestaña «Playoffs LKK» del Excel no se toca. El 1.º y el 2.º pasan directos a semifinales.',
    rows: (v, changed) => changed.map(f => webRow('Cuadro', f.name, '', 'Equipo', v[f.name])),
    ok: 'Cuadro cambiado ✓',
  };
}
function bracketMatchEditor(id) {
  const m = bracketData()?.matches.find(x => x.id === id);
  if (!m) return null;
  const nm = s => s.team || s.label;
  return {
    kicker: `LKK · playoffs · ${m.id} · BO${m.bo}`, title: `${nm(m.A)} vs ${nm(m.B)}`,
    fields: [{ name: 'Resultado', value: m.score ? m.score.join('-') : '', orig: D.PLAYOFFS?.results?.[m.id] || '', placeholder: '2-1',
      hint: `Primero ${nm(m.A)}, luego ${nm(m.B)}. Vacío si aún no se ha jugado.` }],
    check: v => v.Resultado && !/^\d+\s*-\s*\d+$/.test(v.Resultado) ? 'Escribe el resultado así: 2-1' : '',
    rows: (v, changed) => changed.map(() => webRow('Cuadro', m.id, '', 'Resultado', v.Resultado.replace(/\s/g, ''))),
    ok: 'Resultado guardado ✓',
  };
}

/* --- historial: todo lo cambiado desde la web, con deshacer --- */
function describe(w) {
  const f = w.field.toLowerCase(), val = w.value || 'vacío';
  switch (w.type) {
    case 'Resultado': return `Nueva serie: <b>${esc(w.para)}</b> ${esc(w.value)} (${esc(w.date)}${w.field ? ', ' + esc(w.field) : ''})`;
    case 'Serie': return w.field === 'Borrar' ? `Quitada la serie contra <b>${esc(w.para)}</b> del ${esc(w.date)}` : `Serie contra <b>${esc(w.para)}</b> del ${esc(w.date)}: ${esc(f)} → <b>${esc(val)}</b>`;
    case 'Evento': return EVENT_KINDS[w.field] ? `Calendario: <b>${esc(w.para)}</b> el ${esc(w.date)}${w.value ? ' a las ' + esc(w.value) : ''}`
      : w.field === 'Borrar' ? `Quitado del calendario: <b>${esc(w.para)}</b> (${esc(w.date)})` : `Calendario, <b>${esc(w.para)}</b> (${esc(w.date)}): ${esc(f)} → <b>${esc(val)}</b>`;
    case 'SoloQ': return norm(w.para) === 'equipo' ? `SoloQ: objetivo → <b>${esc(val)}</b>` : `SoloQ de <b>${esc(w.para)}</b>: ${esc(f)} → <b>${esc(val)}</b>`;
    case 'Rival': return `Ficha de <b>${esc(w.para)}</b>: ${esc(f)} → <b>${esc(val)}</b>`;
    case 'Scouting': return `Apunte sobre <b>${esc(w.para)}</b>: ${esc(w.field)} ${esc(w.value)}`;
    case 'Disponibilidad': return `Disponibilidad de <b>${esc(w.para)}</b> (${esc(w.field.replace(/^S/, 's'))})`;
    case 'Cuadro': return w.field === 'Equipo' ? `Cuadro de playoffs: <b>${esc(w.para)}</b> → <b>${esc(val)}</b>` : `Cuadro de playoffs, <b>${esc(w.para)}</b>: ${esc(val)}`;
    case 'Replay': return `Partida guardada <b>${esc(w.para)}</b>: ${esc(f)} → <b>${esc(val)}</b>`;
    default: return `${esc(w.type)}: ${esc(w.para)} ${esc(w.field)} ${esc(w.value)}`;
  }
}
function historyView() {
  const list = [...WEB].reverse();
  const rows = list.map(w => `<li><div><span>${describe(w)}</span><small class="muted">${esc(w.who || 'Alguien')} · ${esc(w.when)}</small></div>${BRIDGE ? `<button type="button" class="ghost" data-act="rmweb" data-id="${esc(w.id)}" title="Quita este cambio: vuelve lo que hubiera antes">Deshacer</button>` : ''}</li>`).join('');
  return {
    kicker: 'De dónde sale cada cosa', title: 'Datos y cambios',
    html: `<ul class="origin">
        <li><span class="src excel">Excel</span><div><b>Lo que apunta el coach</b> en sus pestañas (Calendario, fichas de rivales, Soloq, Horarios…). La web lo lee cada media hora y <b>nunca lo modifica</b>. Última lectura: <span data-read>${esc(readTime(lastRead()))}</span>.</div></li>
        <li><span class="src web">Web</span><div><b>Lo que se cambia aquí</b>: se guarda al momento en la pestaña «${WEB_TAB}» del mismo Excel, una fila por cambio, y se pone encima de lo del Excel. Si algo se ha cambiado varias veces, vale lo último. Al deshacer un cambio, vuelve lo de antes.</div></li>
        ${SOLOQ.source === 'riot' ? '<li><span class="src riot">Riot</span><div><b>SoloQ</b>: partidas y liga de cada uno, de la API de Riot, cada media hora.</div></li>' : ''}
      </ul>
      <h3 class="eyebrow" style="margin:18px 0 8px">Cambios hechos desde la web (${WEB.length})</h3>
      ${rows ? `<ul class="changes">${rows}</ul>` : '<p class="note">Todavía no se ha cambiado nada desde la web.</p>'}`,
  };
}

/* --- arriba: quién eres y cambios --- */
function drawTools() {
  const el = document.getElementById('tools');
  if (!el || !el.insertAdjacentHTML) return;
  el.innerHTML = BRIDGE ? `${whoPicker()}<button type="button" class="ghost tool-btn" data-act="history" title="De dónde sale cada dato y qué se ha cambiado desde la web">Cambios${WEB.length ? ` <b>${WEB.length}</b>` : ''}</button>` : '';
}
drawTools();

// Tarjeta de disponibilidad de una persona; con «Cambiar» las celdas se pueden pulsar
const AV_CLASS = v => v === 'g' ? 'g' : v === 'r' ? 'r' : 'n';
const AV_TITLE = v => v === 'g' ? 'Puede' : v === 'r' ? 'No puede' : 'Sin rellenar';
function availCard([name, grid, w], head) {
  const ed = state.avEdit?.name === name ? state.avEdit : null;
  const cur = ed ? ed.grid : grid;
  let g = head;
  AVAIL.hours.forEach((h, hi) => {
    g += `<div class="t">${h}</div>`;
    for (let di = 0; di < 7; di++) {
      const v = cur ? cur[hi][di] : '-';
      g += ed ? `<button class="c ${AV_CLASS(v)}" data-act="avcell" data-h="${hi}" data-d="${di}" title="${AV_TITLE(v)} · pulsa para cambiar"></button>`
        : `<div class="c ${AV_CLASS(v)}" title="${AV_TITLE(v)}"></div>`;
    }
  });
  const tools = ed ? `<div class="replay-form edit-form">${who() ? '' : whoPicker()}
      <button class="ghost" data-act="avall" data-v="g">Todo verde</button><button class="ghost" data-act="avall" data-v="-">Vaciar</button>
      <button class="go-btn" data-act="avsave">Guardar</button><button class="ghost" data-act="avcancel">Cancelar</button></div>
      <p class="note">Pulsa cada hora: verde (puede) → rojo (no puede) → sin rellenar. Vale para la ${esc(AVAIL.week.replace(/^S/, 's'))}. Se guarda en «${WEB_TAB}»; el Excel no se toca.</p>`
    : BRIDGE && AVAIL.hours.length ? `<button class="ghost" data-act="avedit" data-name="${esc(name)}">Cambiar</button>` : '';
  if (!grid && !ed) return `<section class="panel"><div class="panel-head"><h3>${esc(name)}</h3><div class="chips"><span class="chip warn">Sin rellenar</span>${BRIDGE && AVAIL.hours.length ? `<button class="ghost" data-act="avedit" data-name="${esc(name)}">Rellenar</button>` : ''}</div></div></section>`;
  return `<section class="panel"><div class="panel-head"><h3>${esc(name)}</h3><div class="chips">${w ? webBadge(w) : ''}${grid ? '' : '<span class="chip warn">Sin rellenar</span>'}${ed ? '' : tools}</div></div>
    <div class="avail${ed ? ' editing' : ''}">${g}</div>${ed ? tools : ''}</section>`;
}

/* --- acciones --- */
document.addEventListener('change', e => {
  if (e.target.matches?.('[data-who]')) {
    localStorage.setItem(WHO_KEY, e.target.value);
    document.querySelectorAll('[data-who]').forEach(s => { s.value = e.target.value; });
    if (EDITOR) drawEditor();
  }
});
document.addEventListener('submit', async e => {
  const f = e.target.closest?.('form[data-form]');
  if (!f) return;
  e.preventDefault();
  if (f.dataset.form === 'editor') await submitEditor(f);
});
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-act]');
  if (!t) return;
  const ed = state.avEdit, i = +t.dataset.i;
  switch (t.dataset.act) {
    case 'rmweb':
      if (confirm('¿Deshacer este cambio? Se quita su fila de la pestaña «' + WEB_TAB + '» y vuelve lo que hubiera antes.')) await removeRows([{ id: t.dataset.id }], 'Deshecho ✓');
      break;
    case 'history': openEditor({ history: true }); break;
    case 'edclose': closeEditor(); break;
    case 'edsugg': { const inp = document.getElementById(t.dataset.for); if (inp) { inp.value = t.dataset.v; inp.focus(); } t.parentElement.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === t))); break; }
    case 'whoreset': localStorage.removeItem(WHO_KEY); drawTools(); drawEditor(); break;
    case 'edremove':
      if (EDITOR?.remove && confirm(EDITOR.remove.label + '? Se puede deshacer desde «Cambios».')) { const run = EDITOR.remove.run; if (await run()) closeEditor(); }
      break;
    case 'edrestore':
      if (EDITOR?.restore?.length && confirm('¿Volver a lo que pone el Excel? Se quitan los cambios hechos aquí a esto.')) { if (await removeRows(EDITOR.restore, 'Vuelve a estar como en el Excel ✓')) closeEditor(); }
      break;
    case 'addserie': openEditor(serieEditor(null, t.dataset.r ? { d: t.dataset.d, r: t.dataset.r, comp: t.dataset.comp } : {})); break;
    case 'edserie': openEditor(serieEditor(SERIES[i])); break;
    case 'addev': openEditor(eventEditor(null, { d: t.dataset.d, k: t.dataset.k, h: t.dataset.h })); break;
    case 'edev': openEditor(eventEditor(EVENTS[i])); break;
    case 'edsoloq': openEditor(soloqEditor(i)); break;
    case 'edreplay': { const g = savedGames().find(x => x.id === t.dataset.id); if (g) openEditor(replayEditor(g)); break; }
    case 'edtarget': openEditor(targetEditor()); break;
    case 'bkseeds': openEditor(bracketSeedsEditor()); break;
    case 'bktoggle': state.bkOpen = !state.bkOpen; rerender(); break;
    case 'bkedit': { const e = bracketMatchEditor(t.dataset.id); if (e) openEditor(e); break; }
    case 'edrival': openEditor(rivalEditor(i)); break;
    case 'addnote': openEditor(noteEditor(t.dataset.r || '')); break;
    case 'avedit': {
      const p = AVAIL.people.find(x => x[0] === t.dataset.name);
      state.avEdit = { name: p[0], grid: (p[1] || AVAIL.hours.map(() => '-------')).map(s => s.replace(/y/g, '-')) };
      rerender(); break;
    }
    case 'avcell': {
      const row = ed.grid[+t.dataset.h].split(''), d = +t.dataset.d;
      row[d] = { '-': 'g', g: 'r', r: '-' }[row[d]] || 'g';
      ed.grid[+t.dataset.h] = row.join(''); rerender(); break;
    }
    case 'avall': ed.grid = ed.grid.map(() => t.dataset.v.repeat(7)); rerender(); break;
    case 'avcancel': state.avEdit = null; rerender(); break;
    case 'avsave':
      if (!who()) { toast('Elige antes quién eres', true); break; }
      if (await addWeb(webRow('Disponibilidad', ed.name, '', AVAIL.week, ed.grid.join('/')), `Disponibilidad de ${ed.name} guardada ✓`)) { state.avEdit = null; rerender(); }
      break;
  }
});
// Cerrar el panel al pulsar fuera de él
document.getElementById('editor')?.addEventListener?.('click', e => { if (e.target.id === 'editor') closeEditor(); });

/* --- estado de la actualización automática --- */
// La web solo se vuelve a publicar cuando cambia algo: UPDATED es la hora del último cambio, no la de la última comprobación.
// Para saber si la actualización automática sigue funcionando, se mira en GitHub cuándo salió bien la última publicación.
let CHECKED = null;
const lastRead = () => CHECKED && CHECKED > new Date(UPDATED) ? CHECKED : new Date(UPDATED);
const madridHour = (fmt => d => +fmt.format(d))(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', hour: 'numeric', hourCycle: 'h23' }));
// Se publica de 9:00 a 1:00 (hora de España): las horas de la noche no cuentan como retraso
const activeMinutes = (from, to) => { let n = 0; for (let t = +from; t < +to && n < 1440; t += 5 * 60e3) { const h = madridHour(new Date(t)); if (h >= 9 || h < 1) n += 5; } return n; };
const ago = d => { const m = Math.round((Date.now() - d) / 60e3); return m < 1 ? 'ahora mismo' : m < 60 ? `hace ${m} min` : m < 36 * 60 ? `hace ${Math.round(m / 60)} h` : `hace ${Math.round(m / 1440)} días`; };
function repoApi() {
  const host = String(location.hostname || '').match(/^([\w-]+)\.github\.io$/i), repo = String(location.pathname || '').split('/')[1];
  return host && repo ? { api: `https://api.github.com/repos/${host[1]}/${repo}`, web: `https://github.com/${host[1]}/${repo}/actions` } : null;
}
async function checkPublishing() {
  const where = repoApi(); if (!where) return; // en local no hay GitHub que mirar
  checkPublishing.at = Date.now();
  let runs;
  try {
    const r = await fetch(`${where.api}/actions/workflows/publicar.yml/runs?per_page=20&exclude_pull_requests=true`, { cache: 'no-store' });
    if (!r.ok) return; // sin respuesta de GitHub (por ejemplo, demasiadas consultas): no se dice nada
    runs = (await r.json()).workflow_runs || [];
  } catch { return; }
  // Las canceladas son las que GitHub descarta porque ya venía otra detrás
  const done = runs.filter(r => r.status === 'completed' && !['cancelled', 'skipped', 'neutral'].includes(r.conclusion));
  const ok = done.find(r => r.conclusion === 'success'), last = done[0];
  const running = runs.some(r => r.status !== 'completed');
  if (ok) CHECKED = new Date(ok.updated_at);
  const link = url => `<a href="${esc(url)}" target="_blank" rel="noopener">Ver en GitHub</a>`;
  let problem = '';
  if (last && last.conclusion !== 'success')
    problem = `<b>La última actualización ha fallado</b> (${esc(readTime(new Date(last.updated_at)))}). Lo que ves es de la última que salió bien${ok ? `, ${esc(ago(CHECKED))}` : ''}; se vuelve a intentar cada media hora. ${link(last.html_url)}`;
  else if (ok && !running && activeMinutes(CHECKED, new Date()) > 75)
    problem = `<b>La web no se actualiza desde ${esc(readTime(CHECKED))}</b>. La actualización automática parece parada: avisa a quien gestiona la web. ${link(where.web)}`;
  const box = document.getElementById('status');
  if (box) { box.innerHTML = problem ? `<div class="alert bad" role="status">${problem}</div>` : ''; box.hidden = !problem; }
  const foot = document.getElementById('updated');
  if (foot && CHECKED) foot.textContent = `Último cambio en los datos: ${readTime(new Date(UPDATED))}. Comprobado ${ago(CHECKED)}${running ? ' (actualizando ahora…)' : ''}; se actualiza sola cada media hora, de 9:00 a 1:00.`;
  document.querySelectorAll('[data-read]').forEach(el => { el.textContent = readTime(lastRead()); });
}
checkPublishing();
// Al volver a la pestaña, si hace rato de la última consulta (GitHub deja unas 60 por hora sin cuenta)
document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - (checkPublishing.at || 0) > 10 * 60e3) checkPublishing(); });

// En el móvil no hay ratón: al tocar una celda con detalle (por ejemplo, un mapa de la LKK), el detalle sale abajo
document.addEventListener('click', e => { const td = e.target.closest?.('td[title]'); if (td && window.matchMedia?.('(hover: none)').matches) toast(td.title); });
