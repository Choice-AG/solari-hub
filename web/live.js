/* ---------------- CAMBIOS DESDE LA WEB ----------------
   Lo que se apunta en la web se guarda en dos pestañas propias del Excel, «Replays» y «Desde la web»,
   a través del puente (Google Apps Script, carpeta puente/). Las pestañas del coach no se tocan nunca:
   la web junta lo suyo con lo apuntado aquí, y si el Excel ya tiene un dato, manda el del Excel. */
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
// Partidas guardadas con la misma forma que una replay leída del archivo (para dibujar el mismo resumen)
function savedGames() {
  const by = REPLAYS.reduce((m, r) => m.set(r.id, [...(m.get(r.id) || []), r]), new Map());
  return [...by.values()].map(rows => {
    const ours = rows.find(r => r.team === 'us') || rows[0];
    const teams = {};
    rows.forEach(r => { teams[r.side] ||= r.obj; });
    return {
      id: ours.id, date: ours.date, rival: ours.rival, type: ours.type, min: ours.min, us: ours.side, win: ours.win, saved: true, teams,
      players: rows.map(r => ({ ...r, team: r.side })),
    };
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

// Junta lo apuntado en la web con lo del Excel
function applyWeb() {
  // Resultados: solo las series que el Excel aún no tiene (si el coach la apunta, manda la suya)
  const flagOf = r => BASE_SERIES.find(s => norm(s.r) === norm(r) && s.c)?.c || '';
  const extra = WEB.filter(w => w.type === 'Resultado').map(w => {
    const m = w.value.match(/^(\d+)\s*-\s*(\d+)$/), d = toIso(w.date);
    if (!m || !d || !w.para) return null;
    const comp = (w.field.match(/LKK|ACE/i) || [])[0]?.toUpperCase() || null;
    return { d, r: w.para, c: flagOf(w.para) || (comp ? 'ES' : ''), f: ((w.field.match(/BO\d/i) || [''])[0]).toUpperCase(), us: +m[1], them: +m[2], comp, web: w };
  }).filter(s => s && !BASE_SERIES.some(b => b.d === s.d && norm(b.r) === norm(s.r)));
  SERIES.splice(0, SERIES.length, ...BASE_SERIES, ...extra);
  // Disponibilidad: el último cambio de cada uno para la semana que marca el Excel
  AVAIL.people.forEach((p, i) => {
    const w = WEB.filter(x => x.type === 'Disponibilidad' && norm(x.para) === norm(p[0]) && x.field === AVAIL.week).pop();
    const grid = w ? w.value.split('/') : null;
    const ok = grid && grid.length === AVAIL.hours.length && grid.every(s => /^[gry-]{7}$/.test(s));
    p[1] = ok ? grid : BASE_AVAIL[i];
    p[2] = ok ? w : null;
  });
  // Scouting: apuntes que se suman a la ficha de cada rival
  SCOUT.forEach(t => { t.web = WEB.filter(x => x.type === 'Scouting' && norm(x.para) === norm(t.name)); });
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
  loadWeb(j.tabs);
  return j;
}
// Al abrir, se leen al momento las pestañas de la web (lo apuntado hace un minuto ya sale)
if (BRIDGE) bridge('read').then(() => rerender(), () => {});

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
  toast('Guardando en el Excel…');
  try { await bridge(action, extra); toast(okMsg); return true; }
  catch (e) { toast('No se ha podido guardar: ' + e.message, true); return false; }
  finally { live.busy = false; rerender(); }
}
const who = () => localStorage.getItem(WHO_KEY) || '';
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const nowText = () => new Date().toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const webRow = (type, para, fecha, campo, valor) => [uid(), nowText(), who(), type, para, fecha, campo, valor];
const addWeb = (row, okMsg) => save('append', { tab: WEB_TAB, rows: [row] }, okMsg);

/* --- piezas de interfaz que usan las vistas --- */
const whoPicker = () => `<label>Apuntas como<select class="search" data-who>${['', ...WHO_OPTIONS].map(n => `<option value="${esc(n)}"${n === who() ? ' selected' : ''}>${n ? esc(n) : 'Elige quién eres'}</option>`).join('')}</select></label>`;
const noBridge = () => '<p class="note">Para guardar desde la web falta conectar el puente con el Excel (ver README).</p>';
const webBadge = w => `<span class="chip web" title="Apuntado desde la web${w.who ? ' por ' + esc(w.who) : ''}${w.when ? ', ' + esc(w.when) : ''}">web${w.who ? ' · ' + esc(w.who) : ''}</span>`;
const rmWeb = w => BRIDGE ? `<button class="x" data-act="rmweb" data-id="${esc(w.id)}" title="Quitar (se borra de la pestaña «${WEB_TAB}»)" aria-label="Quitar">×</button>` : '';
const teamList = () => `<datalist id="team-list">${[...new Set([...SERIES.map(s => s.r), ...EVENTS.filter(e => e.rival).map(e => e.rival), ...SCOUT.map(t => t.name)])].sort().map(t => `<option value="${esc(t)}">`).join('')}</datalist>`;
const champList = () => `<datalist id="champ-list">${CHAMPIONS.map(c => `<option value="${esc(c)}">`).join('')}</datalist>`;

// Formulario de resultado. Con `fixed` (un partido del calendario) solo pide el marcador.
function resultForm(fixed = null) {
  if (!BRIDGE) return fixed ? '' : noBridge();
  const n = sel => [0, 1, 2, 3].map(i => `<option${i === sel ? ' selected' : ''}>${i}</option>`).join('');
  const formats = [...new Set(['BO1', 'BO3', 'BO5', ...BASE_SERIES.map(s => s.f).filter(f => /^BO\d$/.test(f))])].sort();
  const fmt = fixed?.comp ? 'BO3' : 'BO1';
  return `<form class="replay-form edit-form" data-form="result">
    ${fixed ? `<input type="hidden" name="date" value="${esc(fixed.date)}"><input type="hidden" name="rival" value="${esc(fixed.rival)}"><input type="hidden" name="comp" value="${esc(fixed.comp || '')}">`
      : `<label>Fecha<input type="date" name="date" class="search" required value="${isoOf(TODAY)}"></label>
         <label>Rival<input name="rival" class="search" list="team-list" required placeholder="Nombre del equipo"></label>
         <label>Tipo<select name="comp" class="search"><option value="">Scrim</option><option>LKK</option><option>ACE</option></select></label>`}
    <label>Formato<select name="f" class="search">${formats.map(f => `<option${f === fmt ? ' selected' : ''}>${f}</option>`).join('')}</select></label>
    <label>Nosotros<select name="us" class="search">${n(fixed ? 2 : 1)}</select></label>
    <label>Ellos<select name="them" class="search">${n(0)}</select></label>
    ${whoPicker()}
    <button class="go-btn">Guardar resultado</button>
  </form>${fixed ? '' : teamList()}`;
}

// Apuntes de scouting de un rival (los de la web) y el formulario para añadir más
const SCOUT_FIELDS = ['Nota', 'Ban', 'Pick TOP', 'Pick JNG', 'Pick MID', 'Pick ADC', 'Pick SUP'];
function webNotes(list) {
  if (!list.length) return '';
  return `<ul class="web-notes">${list.map(w => {
    const isChamp = w.field !== 'Nota' && champName(w.value);
    return `<li><span class="eyebrow">${esc(w.field)}</span> ${isChamp ? champ(champName(w.value)) : esc(w.value)} ${webBadge(w)} ${rmWeb(w)}</li>`;
  }).join('')}</ul>`;
}
function scoutForm(rival = '') {
  if (!BRIDGE) return '';
  return `<form class="replay-form edit-form" data-form="scout">
    ${rival ? `<input type="hidden" name="rival" value="${esc(rival)}">` : `<label>Rival<input name="rival" class="search" list="team-list" required placeholder="Nombre del equipo"></label>`}
    <label>Qué<select name="field" class="search">${SCOUT_FIELDS.map(f => `<option>${f}</option>`).join('')}</select></label>
    <label style="flex:1 1 180px">Apunte<input name="value" class="search" list="champ-list" required placeholder="Campeón o nota"></label>
    ${whoPicker()}
    <button class="go-btn">Añadir</button>
  </form>`;
}
function scoutWebBlock(t) {
  const notes = webNotes(t.web || []);
  if (!notes && !BRIDGE) return '';
  return `<div class="web-block">${notes ? `<span class="eyebrow">Apuntes del equipo</span>${notes}` : ''}${BRIDGE ? `<details class="add"><summary>+ Añadir apunte</summary>${scoutForm(t.name)}</details>` : ''}</div>`;
}
function otherScoutPanel() {
  const others = WEB.filter(w => w.type === 'Scouting' && !SCOUT.some(t => norm(t.name) === norm(w.para)));
  if (!others.length && !BRIDGE) return '';
  const byRival = others.reduce((m, w) => m.set(w.para, [...(m.get(w.para) || []), w]), new Map());
  return `<section class="panel"><div class="panel-head"><h2>Apuntes de otros rivales</h2><span class="note">Equipos que aún no tienen ficha</span></div>
    ${[...byRival].map(([r, list]) => `<div class="web-block"><h3>${esc(r)}</h3>${webNotes(list)}</div>`).join('')}
    ${scoutForm()}${teamList()}</section>`;
}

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
  const tools = ed ? `<div class="replay-form edit-form">${whoPicker()}
      <button class="ghost" data-act="avall" data-v="g">Todo verde</button><button class="ghost" data-act="avall" data-v="-">Vaciar</button>
      <button class="go-btn" data-act="avsave">Guardar</button><button class="ghost" data-act="avcancel">Cancelar</button></div>
      <p class="note">Pulsa cada hora: verde (puede) → rojo (no puede) → sin rellenar. Vale para la ${esc(AVAIL.week.replace(/^S/, 's'))}.</p>`
    : BRIDGE && AVAIL.hours.length ? `<button class="ghost" data-act="avedit" data-name="${esc(name)}">Cambiar</button>` : '';
  if (!grid && !ed) return `<section class="panel"><div class="panel-head"><h3>${esc(name)}</h3><div class="chips"><span class="chip warn">Sin rellenar</span>${BRIDGE && AVAIL.hours.length ? `<button class="ghost" data-act="avedit" data-name="${esc(name)}">Rellenar</button>` : ''}</div></div></section>`;
  return `<section class="panel"><div class="panel-head"><h3>${esc(name)}</h3><div class="chips">${w ? webBadge(w) : ''}${grid ? '' : '<span class="chip warn">Sin rellenar</span>'}${ed ? '' : tools}</div></div>
    <div class="avail${ed ? ' editing' : ''}">${g}</div>${ed ? tools : ''}</section>`;
}

/* --- acciones --- */
document.addEventListener('change', e => { if (e.target.matches?.('[data-who]')) { localStorage.setItem(WHO_KEY, e.target.value); document.querySelectorAll('[data-who]').forEach(s => { s.value = e.target.value; }); } });
document.addEventListener('submit', async e => {
  const f = e.target.closest?.('form[data-form]');
  if (!f) return;
  e.preventDefault();
  if (!who()) { toast('Elige antes quién eres en «Apuntas como»', true); return; }
  const v = Object.fromEntries(new FormData(f));
  if (f.dataset.form === 'result') {
    const rival = v.rival.trim();
    if (!v.date || !rival) { toast('Falta la fecha o el rival', true); return; }
    await addWeb(webRow('Resultado', rival, toDmy(v.date), [v.f, v.comp].filter(Boolean).join(' '), `${v.us}-${v.them}`), `Resultado guardado: ${rival} ${v.us}-${v.them} ✓`);
  } else if (f.dataset.form === 'scout') {
    const text = v.value.trim(), rival = v.rival.trim();
    if (!text || !rival) return;
    const value = v.field === 'Nota' ? text : (champName(text) || text);
    await addWeb(webRow('Scouting', rival, '', v.field, value), 'Apunte guardado ✓');
  }
});
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-act]');
  if (!t) return;
  const ed = state.avEdit;
  switch (t.dataset.act) {
    case 'rmweb':
      if (confirm('¿Quitar este apunte? Se borra de la pestaña «' + WEB_TAB + '» del Excel.')) await save('remove', { tab: WEB_TAB, id: t.dataset.id }, 'Quitado ✓');
      break;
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
      if (!who()) { toast('Elige antes quién eres en «Apuntas como»', true); break; }
      if (await addWeb(webRow('Disponibilidad', ed.name, '', AVAIL.week, ed.grid.join('/')), `Disponibilidad de ${ed.name} guardada ✓`)) { state.avEdit = null; rerender(); }
      break;
  }
});
