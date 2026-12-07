/* ---------------- REPLAYS ----------------
   Lee los .rofl en el navegador (el archivo no se sube a ningún sitio) y guarda sus datos
   en la pestaña «Replays» del Excel a través del puente (o los copia para pegarlos a mano). */
const RIOT_POS = { TOP: 'TOP', JUNGLE: 'JNG', MIDDLE: 'MID', BOTTOM: 'ADC', UTILITY: 'SUP' };
const ROLE_ORDER = ['TOP', 'JNG', 'MID', 'ADC', 'SUP'];
// Nombres de cuenta de cada jugador (config.json: lkk y accounts, para quien ha cambiado de cuenta)
const ACCOUNT_OF = new Map(PLAYERS.flatMap(p => [p.lkk, p.name, ...(p.accounts || [])].filter(Boolean).map(a => [norm(a), p])));
const OUR_NAMES = new Set([...ACCOUNT_OF.keys(), ...KARKUP.players.map(p => norm(p[0]))]);
const playerOf = name => ACCOUNT_OF.get(norm(name))?.name || name;
state.replays = []; state.replayErrors = [];

// Busca el objeto JSON que empieza en `start` contando llaves (respetando las cadenas)
function jsonEnd(text, start) {
  let depth = 0, inStr = false, escp = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inStr) { if (escp) escp = false; else if (c === '\\') escp = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true; else if (c === '{') depth++; else if (c === '}' && !--depth) return i + 1;
  }
  return -1;
}
async function replayMeta(file) {
  // Formato actual: el JSON va al final y los 4 últimos bytes dicen cuánto mide
  const len = new DataView(await file.slice(file.size - 4).arrayBuffer()).getUint32(0, true);
  if (len > 0 && len < file.size) {
    try { const m = JSON.parse(await file.slice(file.size - 4 - len, file.size - 4).text()); if (m.statsJson) return m; } catch { /* formato antiguo */ }
  }
  // Formato antiguo: el JSON va al principio
  const bytes = new Uint8Array(await file.slice(0, Math.min(file.size, 2e6)).arrayBuffer());
  const text = new TextDecoder('latin1').decode(bytes);
  const i = text.indexOf('{"gameLength"'), j = i < 0 ? -1 : jsonEnd(text, i);
  if (j > 0) { const m = JSON.parse(new TextDecoder().decode(bytes.subarray(i, j))); if (m.statsJson) return m; }
  throw new Error('no parece una replay de League of Legends');
}
const n0 = v => Number(v) || 0;
async function readReplay(file) {
  const meta = await replayMeta(file);
  const players = JSON.parse(meta.statsJson).map(p => ({
    name: p.RIOT_ID_GAME_NAME || p.NAME || p.SUMMONER_NAME || '?',
    team: String(p.TEAM), win: p.WIN === 'Win',
    role: RIOT_POS[p.TEAM_POSITION || p.INDIVIDUAL_POSITION] || '',
    champ: champName(p.SKIN || ''),
    k: n0(p.CHAMPIONS_KILLED), d: n0(p.NUM_DEATHS), a: n0(p.ASSISTS),
    cs: n0(p.MINIONS_KILLED) + n0(p.NEUTRAL_MINIONS_KILLED), gold: n0(p.GOLD_EARNED),
    dmg: n0(p.TOTAL_DAMAGE_DEALT_TO_CHAMPIONS), vis: n0(p.VISION_SCORE),
  }));
  const ours = t => players.filter(p => p.team === t && OUR_NAMES.has(norm(p.name))).length;
  const us = ours('200') > ours('100') ? '200' : '100';
  const date = isoOf(new Date(file.lastModified));
  const s = SERIES.find(x => x.d === date) || EVENTS.find(e => e.date === date && e.kind === 'match');
  return {
    id: file.name.replace(/\.rofl$/i, ''), date, min: Math.round(n0(meta.gameLength) / 6000) / 10,
    players, us, rival: s ? (s.r || s.rival) : '', type: s?.comp || 'Scrim',
  };
}
const sideOf = (g, mine) => g.players.filter(p => (p.team === g.us) === mine).sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role));
const wonBy = g => sideOf(g, true)[0]?.win;
const dec = n => String(n).replace('.', ',');
const dmy = iso => iso.split('-').reverse().join('/');
// Las 10 filas de una partida: vuestros 5 jugadores y los 5 del rival
function replayValues(g) {
  return [true, false].flatMap(mine => sideOf(g, mine).map(p => [
    g.id, dmy(g.date), g.rival, g.type, g.us === '100' ? 'Azul' : 'Rojo', wonBy(g) ? 'Victoria' : 'Derrota', g.min,
    mine ? TEAM : (g.rival || 'Rival'), p.name, p.role, p.champ, p.k, p.d, p.a, p.cs, p.gold, p.dmg, p.vis,
  ]));
}
const replayRows = g => replayValues(g).map(r => r.map(v => typeof v === 'number' ? dec(v) : v).join('\t')).join('\n');
async function copyText(text, btn) {
  try { await navigator.clipboard.writeText(text); btn.textContent = 'Copiado ✓'; }
  catch { btn.textContent = 'No se ha podido copiar'; }
  setTimeout(() => { btn.textContent = btn.dataset.label; }, 2500);
}
async function addReplayFiles(files) {
  for (const f of files) {
    if (!/\.rofl$/i.test(f.name)) { state.replayErrors.push(`${f.name}: no es un archivo .rofl`); continue; }
    if (state.replays.some(g => g.id === f.name.replace(/\.rofl$/i, ''))) continue;
    try { state.replays.push(await readReplay(f)); } catch (err) { state.replayErrors.push(`${f.name}: ${err.message}`); }
  }
  state.replays.sort((a, b) => b.date.localeCompare(a.date));
  rerender();
}

function scoreTable(list, mine) {
  const teamK = list.reduce((s, p) => s + p.k, 0) || 1;
  return `<div class="scroll"><table><thead><tr><th>Rol</th><th>Jugador</th><th>Campeón</th><th class="r">K / M / A</th><th class="r">KP</th><th class="r">CS</th><th class="r">Oro</th><th class="r">Daño</th><th class="r">Visión</th></tr></thead><tbody>
    ${list.map(p => `<tr class="${mine && OUR_NAMES.has(norm(p.name)) ? 'us' : ''}"><td>${esc(p.role)}</td><td>${esc(p.name)}</td><td>${champ(p.champ)}</td>
      <td class="r num">${p.k} / ${p.d} / ${p.a}</td><td class="r num">${Math.round((p.k + p.a) / teamK * 100)}%</td><td class="r num">${p.cs}</td>
      <td class="r num">${p.gold.toLocaleString('es-ES')}</td><td class="r num">${p.dmg.toLocaleString('es-ES')}</td><td class="r num">${p.vis}</td></tr>`).join('')}
  </tbody></table></div>`;
}

function renderReplays() {
  const inSheet = new Set(REPLAYS.map(r => r.id));
  const teams = [...new Set(SERIES.map(s => s.r))].sort();
  const cards = state.replays.map((g, i) => {
    const won = wonBy(g);
    return `<section class="panel">
      <div class="panel-head"><h2>${pill(won ? 'W' : 'L')} ${esc(g.rival || 'Rival sin poner')}</h2>
        <span class="note">${esc(g.id)} · ${dec(g.min)} min · lado ${g.us === '100' ? 'azul' : 'rojo'}${inSheet.has(g.id) ? ' · <span class="chip warn">Ya está en el Excel</span>' : ''}</span></div>
      <div class="replay-form">
        <label>Fecha<input type="date" class="search" data-rf="date" data-i="${i}" value="${esc(g.date)}"></label>
        <label>Rival<input class="search" list="rival-list" data-rf="rival" data-i="${i}" value="${esc(g.rival)}" placeholder="Nombre del equipo"></label>
        <label>Tipo<select class="search" data-rf="type" data-i="${i}">${['Scrim', 'LKK', 'ACE'].map(t => `<option${t === g.type ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
        <button class="ghost" data-act="swapside" data-i="${i}" title="Si no ha acertado cuál es vuestro equipo">Cambiar de equipo</button>
      </div>
      <h3>${esc(TEAM)}</h3>${scoreTable(sideOf(g, true), true)}
      <h3>${esc(g.rival || 'Rival')}</h3>${scoreTable(sideOf(g, false), false)}
      <div class="chips">${BRIDGE ? `<button class="go-btn" data-act="savereplay" data-i="${i}"${inSheet.has(g.id) ? ' disabled' : ''}>Guardar en el Excel</button>
        <button class="ghost" data-act="copyrows" data-i="${i}" data-label="Copiar filas">Copiar filas</button>`
        : `<button class="go-btn" data-act="copyrows" data-i="${i}" data-label="Copiar las 10 filas para el Excel">Copiar las 10 filas para el Excel</button>`}
        <button class="ghost" data-act="rmreplay" data-i="${i}">Quitar</button></div>
    </section>`;
  }).join('');

  const games = [...REPLAYS.reduce((m, r) => m.set(r.id, [...(m.get(r.id) || []), r]), new Map()).values()]
    .map(rows => ({ ...rows[0], us: rows.filter(r => r.team === 'us').sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role)) }))
    .sort((a, b) => b.date.localeCompare(a.date));
  const per = new Map();
  REPLAYS.filter(r => r.team === 'us').forEach(r => {
    const who = playerOf(r.name);
    const o = per.get(who) || { name: who, accounts: new Set(), role: r.role, g: 0, k: 0, d: 0, a: 0, cs: 0, dmg: 0, vis: 0, min: 0, champs: {} };
    o.accounts.add(r.name);
    o.g++; o.k += r.k; o.d += r.d; o.a += r.a; o.cs += r.cs; o.dmg += r.dmg; o.vis += r.vis; o.min += r.min || 0;
    o.champs[r.champ] = (o.champs[r.champ] || 0) + 1; per.set(who, o);
  });
  const perRows = [...per.values()].sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role));
  const perMin = (v, m) => m ? fmt1(Math.round(v / m * 10) / 10) : '—';

  return `<div class="head"><div><span class="eyebrow">Se leen en tu navegador: la replay no se sube a ningún sitio</span><h1>Replays</h1></div></div>
    <label class="drop" id="rofl-drop"><input type="file" id="rofl" accept=".rofl" multiple hidden>
      <b>Arrastra aquí las replays (.rofl) o pulsa para elegirlas</b>
      <span class="note">Están en Documentos\\League of Legends\\Replays. Se pueden poner varias a la vez.</span></label>
    ${state.replayErrors.length ? `<div class="alert"><b>No se han podido leer:</b> ${state.replayErrors.map(esc).join(' · ')}</div>` : ''}
    <datalist id="rival-list">${teams.map(t => `<option value="${esc(t)}">`).join('')}</datalist>
    ${cards}
    ${state.replays.length && !BRIDGE ? `<section class="panel"><div class="panel-head"><h2>Cómo pasarlo al Excel</h2></div>
      <p class="note">Abre la pestaña <b>Replays</b> del Excel, pulsa en la primera celda vacía de la columna A y pega (Ctrl+V). Una partida son 10 filas: vuestros 5 jugadores y los 5 del rival. Revisa antes la fecha, el rival y el tipo.</p>
      <p class="note">Si la pestaña aún no existe, créala y pega primero la cabecera: <button class="ghost" data-act="copyhead" data-label="Copiar cabecera">Copiar cabecera</button></p></section>` : ''}
    <section class="panel"><div class="panel-head"><h2>Partidas guardadas en el Excel</h2><span class="note">${games.length} partidas en la pestaña «Replays»</span></div>
      ${games.length ? `<div class="scroll"><table><thead><tr><th>Fecha</th><th>Rival</th><th>Tipo</th><th></th><th class="r">Min</th><th>Vuestros campeones</th><th></th></tr></thead><tbody>
        ${games.map(g => `<tr><td>${esc(fmtShort(g.date))}</td><td>${esc(g.rival)}</td><td>${esc(g.type)}</td><td>${pill(g.win ? 'W' : 'L')}</td><td class="r num">${g.min ? dec(g.min) : '—'}</td><td>${g.us.map(r => champ(r.champ)).join(' ')}</td><td class="r">${BRIDGE ? `<button class="x" data-act="rmsaved" data-id="${esc(g.id)}" title="Quitar del Excel" aria-label="Quitar">×</button>` : ''}</td></tr>`).join('')}
      </tbody></table></div>` : `<p class="note">Todavía no hay ninguna. ${BRIDGE ? 'Arrastra una replay y pulsa «Guardar en el Excel».' : 'Cuando pegues las primeras, aparecerán aquí en la siguiente actualización.'}</p>`}
    </section>
    ${perRows.length ? `<section class="panel"><div class="panel-head"><h2>Medias por jugador</h2><span class="note">De las partidas de la pestaña «Replays»</span></div>
      <div class="scroll"><table><thead><tr><th>Jugador</th><th>Rol</th><th class="r">Partidas</th><th class="r">KDA</th><th class="r">CS/min</th><th class="r">Daño/min</th><th class="r">Visión/min</th><th>Más jugados</th></tr></thead><tbody>
      ${perRows.map(o => `<tr><td title="Cuentas: ${esc([...o.accounts].join(', '))}">${esc(o.name)}</td><td>${esc(o.role)}</td><td class="r num">${o.g}</td><td class="r num">${fmt1(Math.round((o.k + o.a) / Math.max(1, o.d) * 10) / 10)}</td>
        <td class="r num">${perMin(o.cs, o.min)}</td><td class="r num">${o.min ? Math.round(o.dmg / o.min) : '—'}</td><td class="r num">${perMin(o.vis, o.min)}</td>
        <td>${Object.entries(o.champs).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([c, n]) => `${champ(c)} <span class="muted num">${n}</span>`).join(' ')}</td></tr>`).join('')}
      </tbody></table></div></section>` : ''}`;
}

document.addEventListener('change', e => {
  if (e.target.id === 'rofl') { addReplayFiles([...e.target.files]); return; }
  const f = e.target.dataset?.rf;
  if (f) { state.replays[+e.target.dataset.i][f] = e.target.value; if (f !== 'rival') rerender(); }
});
document.addEventListener('input', e => { if (e.target.dataset?.rf === 'rival') state.replays[+e.target.dataset.i].rival = e.target.value; });
document.addEventListener('dragover', e => { if (location.hash === '#replays') { e.preventDefault(); document.getElementById('rofl-drop')?.classList.add('over'); } });
document.addEventListener('dragleave', e => { if (e.target.id === 'rofl-drop') e.target.classList.remove('over'); });
document.addEventListener('drop', e => { if (location.hash === '#replays') { e.preventDefault(); addReplayFiles([...e.dataTransfer.files]); } });
document.addEventListener('click', e => {
  const t = e.target.closest('[data-act]'); if (!t) return;
  const g = state.replays[+t.dataset.i];
  switch (t.dataset.act) {
    case 'copyrows': copyText(replayRows(g), t); break;
    case 'copyhead': copyText(REPLAY_HEADER.join('\t'), t); break;
    case 'rmreplay': state.replays.splice(+t.dataset.i, 1); rerender(); break;
    case 'swapside': g.us = g.us === '100' ? '200' : '100'; rerender(); break;
    case 'savereplay':
      if (!g.rival.trim()) { toast('Pon antes el rival', true); break; }
      save('append', { tab: REPLAY_TAB, rows: replayValues(g) }, `Partida contra ${g.rival} guardada ✓`)
        .then(ok => { if (ok) { state.replays = state.replays.filter(x => x !== g); rerender(); } });
      break;
    case 'rmsaved':
      if (confirm('¿Quitar esta partida? Se borran sus 10 filas de la pestaña «Replays» del Excel.')) save('remove', { tab: REPLAY_TAB, id: t.dataset.id }, 'Partida quitada ✓');
      break;
  }
});
