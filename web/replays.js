/* ---------------- REPLAYS ----------------
   Lee los .rofl en el navegador (el archivo no se sube a ningún sitio), enseña un resumen como el
   del final de la partida y guarda los datos en la pestaña «Replays» del Excel a través del puente
   (o los copia para pegarlos a mano). */
const RIOT_POS = { TOP: 'TOP', JUNGLE: 'JNG', MIDDLE: 'MID', BOTTOM: 'ADC', UTILITY: 'SUP' };
const ROLE_ORDER = ['TOP', 'JNG', 'MID', 'ADC', 'SUP'];
// Nombres de cuenta de cada jugador (config.json: lkk y accounts, para quien ha cambiado de cuenta)
const ACCOUNT_OF = new Map(PLAYERS.flatMap(p => [p.lkk, p.name, ...(p.accounts || [])].filter(Boolean).map(a => [norm(a), p])));
const OUR_NAMES = new Set([...ACCOUNT_OF.keys(), ...KARKUP.players.map(p => norm(p[0]))]);
const playerOf = name => ACCOUNT_OF.get(norm(name))?.name || name;
state.replays = []; state.replayErrors = []; state.sumTab = {}; state.openGame = null;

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
const sumOf = (list, k) => list.reduce((s, p) => s + (p[k] || 0), 0);
async function readReplay(file) {
  const meta = await replayMeta(file);
  const players = JSON.parse(meta.statsJson).map(p => ({
    name: p.RIOT_ID_GAME_NAME || p.NAME || p.SUMMONER_NAME || '?',
    team: String(p.TEAM), win: p.WIN === 'Win',
    role: RIOT_POS[p.TEAM_POSITION || p.INDIVIDUAL_POSITION] || '',
    champ: champName(p.SKIN || '') || p.SKIN || '', level: n0(p.LEVEL),
    k: n0(p.CHAMPIONS_KILLED), d: n0(p.NUM_DEATHS), a: n0(p.ASSISTS),
    cs: n0(p.MINIONS_KILLED) + n0(p.NEUTRAL_MINIONS_KILLED), gold: n0(p.GOLD_EARNED),
    dmg: n0(p.TOTAL_DAMAGE_DEALT_TO_CHAMPIONS), taken: n0(p.TOTAL_DAMAGE_TAKEN), mitigated: n0(p.TOTAL_DAMAGE_SELF_MITIGATED),
    vis: n0(p.VISION_SCORE), wards: n0(p.WARD_PLACED), wardsKilled: n0(p.WARD_KILLED), control: n0(p.VISION_WARDS_BOUGHT_IN_GAME),
    turretDmg: n0(p.TOTAL_DAMAGE_DEALT_TO_TURRETS), cc: n0(p.TIME_CCING_OTHERS), dead: n0(p.TOTAL_TIME_SPENT_DEAD),
    multi: Math.min(5, n0(p.LARGEST_MULTI_KILL)),
    spells: [p.SUMMONER_SPELL_1, p.SUMMONER_SPELL_2].map(s => n0(s) ? String(s) : ''),
    keystone: n0(p.KEYSTONE_ID || p.PERK0) ? String(p.KEYSTONE_ID || p.PERK0) : '', sub: n0(p.PERK_SUB_STYLE) ? String(p.PERK_SUB_STYLE) : '',
    items: [0, 1, 2, 3, 4, 5, 6].map(i => n0(p['ITEM' + i]) ? String(p['ITEM' + i]) : ''),
    // Para los objetivos del equipo
    _lostTurrets: n0(p.FRIENDLY_TURRET_LOST), _lostInhibs: n0(p.FRIENDLY_DAMPEN_LOST),
    _dragons: n0(p.DRAGON_KILLS), _barons: n0(p.BARON_KILLS), _grubs: n0(p.HORDE_KILLS), _heralds: n0(p.RIFT_HERALD_KILLS),
  }));
  const ours = t => players.filter(p => p.team === t && OUR_NAMES.has(norm(p.name))).length;
  const us = ours('200') > ours('100') ? '200' : '100';
  // Objetivos: las torres e inhibidores de un equipo son los que ha perdido el otro; el resto, la suma de sus jugadores
  const teams = {};
  for (const t of ['100', '200']) {
    const mine = players.filter(p => p.team === t), enemy = players.filter(p => p.team !== t);
    teams[t] = {
      towers: Math.max(0, ...enemy.map(p => p._lostTurrets)), inhibs: Math.max(0, ...enemy.map(p => p._lostInhibs)),
      dragons: sumOf(mine, '_dragons'), barons: sumOf(mine, '_barons'), grubs: sumOf(mine, '_grubs'), heralds: sumOf(mine, '_heralds'),
    };
  }
  // Fecha: la del archivo; si se guardó de madrugada y la víspera hubo partido, es de la víspera
  const saved = new Date(file.lastModified), day = isoOf(saved);
  const eve = isoOf(new Date(saved.getFullYear(), saved.getMonth(), saved.getDate() - 1));
  const onDay = d => SERIES.find(x => x.d === d) || EVENTS.find(e => e.date === d && e.kind === 'match');
  const s = onDay(day) || (saved.getHours() < 8 ? onDay(eve) : null);
  const date = s ? (s.d || s.date) : day;
  return {
    id: file.name.replace(/\.rofl$/i, ''), date, min: n0(meta.gameLength) / 60000,
    players, us, teams, rival: s ? (s.r || s.rival) : '', type: s?.comp || 'Scrim',
  };
}
const byRole = (a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role);
const sideOf = (g, mine) => g.players.filter(p => (p.team === g.us) === mine).sort(byRole);
const wonBy = g => sideOf(g, true)[0]?.win;
const dec = n => String(n).replace('.', ',');
const dmy = iso => iso.split('-').reverse().join('/');
const spellsText = p => (p.spells || []).filter(Boolean).map(spellName).join(' + ');
const runesText = p => [p.keystone, p.sub].filter(Boolean).map(runeName).join(' · ');
// Las 12 filas de una partida para el Excel, en el orden de REPLAY_HEADER: primero vuestro equipo.
// Cada equipo lleva una fila con lo suyo (fecha, rival, resultado, objetivos, partida…) y debajo sus 5 jugadores, solo con lo de cada uno.
function replayValues(g) {
  return [true, false].flatMap(mine => {
    const players = sideOf(g, mine), side = players[0]?.team || (mine ? g.us : (g.us === '100' ? '200' : '100')), T = g.teams[side] || {};
    const team = [
      dmy(g.date), g.rival, g.type, mmss(g.min), mine ? TEAM : (g.rival || 'Rival'), side === '100' ? 'Azul' : 'Rojo', players[0]?.win ? 'Victoria' : 'Derrota',
      ...Array(23).fill(''),
      T.towers ?? 0, T.dragons ?? 0, T.barons ?? 0, T.grubs ?? 0, T.heralds ?? 0, T.inhibs ?? 0, g.id,
    ];
    return [team, ...players.map(p => [
      ...Array(7).fill(''),
      p.role, p.name, p.champ, p.level, p.k, p.d, p.a, p.cs, p.gold, p.dmg, p.taken, p.mitigated,
      p.vis, p.wards, p.wardsKilled, p.control, p.turretDmg, p.cc, p.dead, MULTI[p.multi] || '',
      spellsText(p), runesText(p), p.items.filter(Boolean).map(itemName).join(', '),
      ...Array(7).fill(''),
    ])];
  });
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

/* --- resumen de una partida, como el del final de la partida o u.gg --- */
const DD = `https://ddragon.leagueoflegends.com/cdn/${ICONS.v}/img`;
const icon = (src, cls, title) => `<img class="${cls}" src="${src}" alt="${esc(title)}" title="${esc(title)}" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'${cls} empty',title:this.title}))">`;
const itemImg = id => id && ICONS.items ? icon(`${DD}/item/${id}.png`, 'it', itemName(id)) : '<span class="it empty"></span>';
const spellImg = id => ICONS.spells?.[id] ? icon(`${DD}/spell/${ICONS.spells[id][0]}.png`, 'sp', spellName(id)) : '<span class="sp empty"></span>';
const runeImg = (id, cls = 'rn') => ICONS.runes?.[id] ? icon(`https://ddragon.leagueoflegends.com/cdn/img/${ICONS.runes[id][0]}`, cls, runeName(id)) : `<span class="${cls} empty"></span>`;
const big = n => n >= 1000 ? `${(n / 1000).toFixed(1).replace('.', ',')}k` : String(Math.round(n));
const thousands = n => Math.round(n || 0).toLocaleString('es-ES');
const kdaOf = p => (p.k + p.a) / Math.max(1, p.d);
const isOurs = (g, p) => p.team === g.us && OUR_NAMES.has(norm(p.name));
const SUM_TABS = [['res', 'Resumen'], ['graf', 'Gráficas'], ['mas', 'Más datos']];
// Orden de las partidas de una serie: el número de la partida (el nombre del archivo) va subiendo
const gameNum = id => +(String(id).match(/(\d+)\D*$/)?.[1] || 0);
const serieKey = s => `${s.d}|${norm(s.r)}`;
const serieTag = s => `${s?.comp || 'Scrim'}${s?.f ? ' ' + s.f : ''}`;
// Partidas por serie: las de una serie apuntada, juntas y en orden; las que no casan con ninguna, por día y rival
function gameGroups(games) {
  const m = new Map();
  games.forEach(g => {
    const s = g.serie, k = s ? serieKey(s) : `${g.date}|${norm(g.rival)}|suelta`;
    if (!m.has(k)) m.set(k, { k, s, date: s?.d || g.date, rival: s?.r || g.rival || 'Rival sin poner', games: [] });
    m.get(k).games.push(g);
  });
  const list = [...m.values()];
  list.forEach(x => {
    x.games.sort((a, b) => gameNum(a.id) - gameNum(b.id) || a.id.localeCompare(b.id));
    x.comp = x.s ? x.s.comp : (compOf(x.games[0].type) || null);
    x.games.forEach((g, i) => { g.map = i + 1; g.tag = `${x.s ? serieTag(x.s) : (g.type || 'Scrim')} · Mapa ${i + 1}`; });
  });
  return list.sort((a, b) => b.date.localeCompare(a.date) || a.rival.localeCompare(b.rival));
}

// Cabecera de la partida: los dos equipos frente a frente, las kills en grande y la comparación de objetivos
function hud(g) {
  const them = g.us === '100' ? '200' : '100';
  const team = (side, label, cls) => {
    const ps = g.players.filter(p => p.team === side), won = ps[0]?.win;
    return `<div class="hud-team ${cls} ${won ? 'win' : 'loss'}">
      <span class="tag">${won ? 'Victoria' : 'Derrota'}</span>
      <b class="hud-name">${esc(label)}</b>
      <span class="hud-sub">Lado ${side === '100' ? 'azul' : 'rojo'} · <span class="num">${sumOf(ps, 'k')} / ${sumOf(ps, 'd')} / ${sumOf(ps, 'a')}</span></span>
      <span class="hud-champs">${sideOf(g, side === g.us).map(p => mono(p.champ || '?')).join('')}</span></div>`;
  };
  const kills = side => sumOf(g.players.filter(p => p.team === side), 'k');
  const T = g.teams[g.us] || {}, R = g.teams[them] || {};
  const gold = side => sumOf(g.players.filter(p => p.team === side), 'gold');
  const rows = [['Oro', gold(g.us), gold(them), big], ['Torres', T.towers, R.towers], ['Dragones', T.dragons, R.dragons], ['Barones', T.barons, R.barons],
    ['Heraldos', T.heralds, R.heralds], ['Larvas', T.grubs, R.grubs], ['Inhibidores', T.inhibs, R.inhibs]];
  return `<div class="hud">
    ${team(g.us, TEAM, 'mine')}
    <div class="hud-score"><span class="tag">${esc(g.tag || g.type || 'Scrim')}</span>
      <div class="hud-kills num"><b class="${g.win ?? wonBy(g) ? 'lead' : ''}">${kills(g.us)}</b><i>–</i><b class="${g.win ?? wonBy(g) ? '' : 'lead'}">${kills(them)}</b></div>
      <span class="hud-time num">${g.min ? mmss(g.min) : ''}</span></div>
    ${team(them, g.rival || 'Rival', 'theirs')}
    <div class="tugs">${rows.map(([label, a = 0, b = 0, f = String]) => `<div class="tug">
      <span class="num ${a > b ? 'ahead' : ''}">${f(a)}</span>
      <div><span class="tug-label">${label}</span><span class="tug-bar"><i style="width:${a + b ? (a / (a + b) * 100).toFixed(1) : 50}%"></i></span></div>
      <span class="num ${b > a ? 'ahead' : ''}">${f(b)}</span></div>`).join('')}</div>
  </div>`;
}
const teamTag = (g, side, label) => {
  const won = g.players.find(p => p.team === side)?.win;
  return `<div class="team-tag ${side === g.us ? 'mine' : 'theirs'}"><span class="tag">${won ? 'Victoria' : 'Derrota'}</span><b>${esc(label)}</b></div>`;
};
// Las dos primeras celdas de cada jugador: campeón con su nivel, hechizos y runas; nombre, rol y campeón
const playerCells = p => `<td><div class="pic"><span class="lvl">${mono(p.champ || '?')}${p.level ? `<b>${p.level}</b>` : ''}</span>
      <span class="pair">${spellImg(p.spells?.[0])}${spellImg(p.spells?.[1])}</span><span class="pair">${runeImg(p.keystone)}${runeImg(p.sub, 'rn sub')}</span></div></td>
    <td class="who"><b>${esc(p.name)}</b><small>${esc(p.role)} · ${esc(p.champ)}</small></td>`;
function scoreRows(g, side, maxDmg) {
  const ps = g.players.filter(p => p.team === side).sort(byRole);
  const kills = sumOf(ps, 'k') || 1;
  return ps.map(p => `<tr class="${isOurs(g, p) ? 'us' : ''}">
    ${playerCells(p)}
    <td class="r num">${p.k} / <span class="deaths">${p.d}</span> / ${p.a}<small>${String(fmt1(Math.round(kdaOf(p) * 10) / 10)).replace('.', ',')} KDA · ${Math.round((p.k + p.a) / kills * 100)}% KP</small></td>
    <td class="dmg num">${thousands(p.dmg)}<span class="bar"><i style="width:${(p.dmg / maxDmg * 100).toFixed(1)}%"></i></span></td>
    <td class="r num hide-sm">${thousands(p.taken)}</td>
    <td class="r num hide-sm">${thousands(p.gold)}</td>
    <td class="r num">${p.cs}<small>${g.min ? String(fmt1(Math.round(p.cs / g.min * 10) / 10)).replace('.', ',') : '—'}/min</small></td>
    <td class="r num hide-sm">${p.vis}<small title="Guardianes puestos / quitados / de control comprados">${p.wards ?? 0} / ${p.wardsKilled ?? 0} / ${p.control ?? 0}</small></td>
    <td><span class="items">${[0, 1, 2, 3, 4, 5].map(i => itemImg(p.items?.[i])).join('')}<span class="trinket">${itemImg(p.items?.[6])}</span></span></td>
  </tr>`).join('');
}
function graphs(g) {
  const metrics = [['Daño a campeones', 'dmg'], ['Daño recibido', 'taken'], ['Daño mitigado', 'mitigated'], ['Oro', 'gold'],
    ['CS', 'cs'], ['Visión', 'vis'], ['Daño a torres', 'turretDmg'], ['Control de masas (s)', 'cc']];
  const order = [...sideOf(g, true), ...sideOf(g, false)];
  return `<div class="graphs">${metrics.map(([label, k]) => {
    const max = Math.max(1, ...order.map(p => p[k] || 0));
    return `<div class="graph"><span class="eyebrow">${label}</span>${order.map(p => `<div class="gbar ${p.team === g.us ? 'mine' : ''}" title="${esc(p.name)} · ${esc(p.champ)}">
      ${mono(p.champ || '?')}<span class="bar"><i style="width:${((p[k] || 0) / max * 100).toFixed(1)}%"></i></span><span class="num">${big(p[k] || 0)}</span></div>`).join('')}</div>`;
  }).join('')}</div>`;
}
function moreTable(g) {
  const order = [...sideOf(g, true), ...sideOf(g, false)];
  return `<div class="scroll"><table class="gboard"><thead><tr><th></th><th>Jugador</th><th class="r">Mitigado</th><th class="r">Daño a torres</th><th class="r">CC (s)</th><th class="r">Muerto (s)</th>
    <th class="r">Guardianes</th><th class="r">Quitados</th><th class="r">Control</th><th>Multikill</th></tr></thead><tbody>
    ${order.map((p, i) => `<tr class="${isOurs(g, p) ? 'us' : ''}${i === 5 ? ' rival-start' : ''}">
      ${playerCells(p)}<td class="r num">${thousands(p.mitigated)}</td><td class="r num">${thousands(p.turretDmg)}</td>
      <td class="r num">${p.cc ?? 0}</td><td class="r num">${p.dead ?? 0}</td><td class="r num">${p.wards ?? 0}</td><td class="r num">${p.wardsKilled ?? 0}</td><td class="r num">${p.control ?? 0}</td>
      <td>${MULTI[p.multi] || '—'}</td></tr>`).join('')}
  </tbody></table></div>`;
}
function gameSummary(g, key) {
  const tab = state.sumTab[key] || 'res';
  const maxDmg = Math.max(1, ...g.players.map(p => p.dmg));
  const them = g.us === '100' ? '200' : '100';
  const head = '<thead><tr><th></th><th>Jugador</th><th class="r">K / M / A</th><th>Daño</th><th class="r hide-sm">Recibido</th><th class="r hide-sm">Oro</th><th class="r">CS</th><th class="r hide-sm">Visión</th><th>Objetos</th></tr></thead>';
  const body = tab === 'graf' ? graphs(g) : tab === 'mas' ? moreTable(g)
    : [[g.us, TEAM], [them, g.rival || 'Rival']].map(([side, label]) => `${teamTag(g, side, label)}
        <div class="scroll"><table class="gboard">${head}<tbody>${scoreRows(g, side, maxDmg)}</tbody></table></div>`).join('');
  return `<div class="sum">
    ${hud(g)}
    <div class="sum-tabs" role="group" aria-label="Vista del resumen">${SUM_TABS.map(([k, l]) => `<button data-act="sumtab" data-key="${esc(key)}" data-v="${k}" aria-pressed="${tab === k}">${l}</button>`).join('')}</div>
    ${body}</div>`;
}

function renderReplays() {
  const saved = savedGames();
  const inSheet = new Set(saved.map(g => g.id));
  // Por serie, con filtro por tipo (el mismo que en Series) y por una serie concreta
  const groups = gameGroups(saved);
  const typeOk = x => state.type === 'all' || (state.type === 'comp' ? !!x.comp : state.type === 'scrim' ? !x.comp : x.comp === state.type.slice(2));
  const picked = groups.find(x => x.k === state.repSerie);
  const shown = picked ? [picked] : groups.filter(typeOk);
  const own = [...new Set(groups.map(x => x.comp).filter(c => c && c !== 'LKK' && c !== 'ACE'))].map(c => ['t:' + c, c]);
  const seg = [['all', 'Todas'], ['comp', 'Competición'], ['scrim', 'Scrims'], ...own].map(([k, l]) => `<button data-act="type" data-v="${esc(k)}" aria-pressed="${!picked && state.type === k}">${esc(l)}</button>`).join('');
  const opts = groups.filter(x => x === picked || typeOk(x)).map(x => `<option value="${esc(x.k)}"${x === picked ? ' selected' : ''}>${esc(`${fmtShort(x.date)} · ${x.rival} · ${x.s ? serieTag(x.s) + ' ' + x.s.us + '-' + x.s.them : 'sin serie'} (${x.games.length} mapa${x.games.length === 1 ? '' : 's'})`)}</option>`).join('');
  const repControls = `<div class="controls"><div class="seg" role="group" aria-label="Tipo">${seg}</div>
    <select id="rep-serie" class="search" aria-label="Serie"><option value="">Todas las series</option>${opts}</select></div>`;
  const openSaved = saved.find(g => g.id === state.openGame);
  const teams = [...new Set(SERIES.map(s => s.r))].sort();
  const cards = state.replays.map((g, i) => {
    const won = wonBy(g);
    // Con qué serie se va a juntar (la del mismo día contra el mismo rival)
    const s = g.rival ? SERIES.find(x => x.d === g.date && sameTeam(x.r, g.rival)) : null;
    const joins = !g.rival ? '' : s ? ` · <span class="chip good">Va con la serie ${esc(serieTag(s))} del ${esc(fmtShort(s.d))} (${s.us}-${s.them})</span>` : ' · <span class="chip warn">Ese día no hay serie contra este rival</span>';
    return `<section class="panel">
      <div class="panel-head"><h2>${pill(won ? 'W' : 'L')} ${esc(g.rival || 'Rival sin poner')}</h2>
        <span class="note">${esc(g.id)} · ${mmss(g.min)} · lado ${g.us === '100' ? 'azul' : 'rojo'}${inSheet.has(g.id) ? ' · <span class="chip warn">Ya está en el Excel</span>' : ''}${joins}</span></div>
      <div class="replay-form">
        <label>Fecha<input type="date" class="search" data-rf="date" data-i="${i}" value="${esc(g.date)}"></label>
        <label>Rival<input class="search" list="rival-list" data-rf="rival" data-i="${i}" value="${esc(g.rival)}" placeholder="Nombre del equipo"></label>
        <label>Tipo<select class="search" data-rf="type" data-i="${i}">${['Scrim', 'LKK', 'ACE'].map(t => `<option${t === g.type ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
        <button class="ghost" data-act="swapside" data-i="${i}" title="Si no ha acertado cuál es vuestro equipo">Cambiar de equipo</button>
      </div>
      ${gameSummary(g, 'f' + g.id)}
      <div class="chips">${BRIDGE ? `<button class="go-btn" data-act="savereplay" data-i="${i}"${inSheet.has(g.id) ? ' disabled' : ''}>Guardar en el Excel</button>
        <button class="ghost" data-act="copyrows" data-i="${i}" data-label="Copiar filas">Copiar filas</button>`
        : `<button class="go-btn" data-act="copyrows" data-i="${i}" data-label="Copiar las 12 filas para el Excel">Copiar las 12 filas para el Excel</button>`}
        <button class="ghost" data-act="rmreplay" data-i="${i}">Quitar</button></div>
    </section>`;
  }).join('');

  const per = new Map();
  REPLAYS.filter(r => r.team === 'us').forEach(r => {
    const who = playerOf(r.name);
    const o = per.get(who) || { name: who, accounts: new Set(), role: r.role, g: 0, k: 0, d: 0, a: 0, cs: 0, dmg: 0, vis: 0, min: 0, champs: {} };
    o.accounts.add(r.name);
    o.g++; o.k += r.k; o.d += r.d; o.a += r.a; o.cs += r.cs; o.dmg += r.dmg; o.vis += r.vis; o.min += r.min || 0;
    o.champs[r.champ] = (o.champs[r.champ] || 0) + 1; per.set(who, o);
  });
  const perRows = [...per.values()].sort(byRole);
  const perMin = (v, m) => m ? String(fmt1(Math.round(v / m * 10) / 10)).replace('.', ',') : '—';

  return `<label class="drop" id="rofl-drop"><input type="file" id="rofl" accept=".rofl" multiple hidden>
      <b>Arrastra aquí las replays (.rofl) o pulsa para elegirlas</b>
      <span class="note">Están en Documentos\\League of Legends\\Replays. Se leen en tu navegador: no se suben a ningún sitio.</span></label>
    ${state.replayErrors.length ? `<div class="alert"><b>No se han podido leer:</b> ${state.replayErrors.map(esc).join(' · ')}</div>` : ''}
    <datalist id="rival-list">${teams.map(t => `<option value="${esc(t)}">`).join('')}</datalist>
    ${cards}
    ${state.replays.length && !BRIDGE ? `<section class="panel"><div class="panel-head"><h2>Cómo pasarlo al Excel</h2></div>
      <p class="note">Abre la pestaña <b>Replays</b> del Excel, pulsa en la primera celda vacía de la columna A y pega (Ctrl+V). Una partida son 12 filas: la de vuestro equipo con vuestros 5 jugadores debajo, y lo mismo del rival. Revisa antes la fecha, el rival y el tipo.</p>
      <p class="note">Si la pestaña aún no existe, créala y pega primero la cabecera: <button class="ghost" data-act="copyhead" data-label="Copiar cabecera">Copiar cabecera</button></p></section>` : ''}
    <section class="panel"><div class="panel-head"><h2>Partidas guardadas en el Excel</h2><span class="note">${saved.length ? 'Agrupadas por serie · pulsa una para ver el resumen' : ''}</span></div>
      ${saved.length ? `${repControls}
        ${shown.length ? `<div class="scroll"><table class="reps"><thead><tr><th>Mapa</th><th></th><th class="r dur">Duración</th><th>Vuestros campeones</th><th class="hide-sm">Sus campeones</th><th></th></tr></thead><tbody>
        ${shown.map(x => `<tr class="rep-group"><td colspan="6"><div class="rg">
            <span class="rg-date">${esc(fmtShort(x.date))}</span><b>${esc(x.rival)}</b>
            ${x.s ? `<span class="chip${x.s.comp ? ' comp' : ''}">${esc(serieTag(x.s))}</span>${pill(res(x.s))}<span class="num">${x.s.us}-${x.s.them}</span>`
              : '<span class="chip warn" title="No hay ninguna serie ese día contra este rival. Cambia el rival o la fecha de la partida (lápiz) para juntarla con su serie.">Sin serie apuntada</span>'}
            <span class="muted">${x.s && x.s.us + x.s.them > x.games.length ? `${x.games.length} de ${x.s.us + x.s.them} mapas guardados` : `${x.games.length} mapa${x.games.length === 1 ? '' : 's'}`}</span></div></td></tr>
          ${x.games.map(g => `<tr class="clickable${state.openGame === g.id ? ' open' : ''}" data-act="opengame" data-id="${esc(g.id)}" tabindex="0" aria-expanded="${state.openGame === g.id}">
            <td style="white-space:nowrap"><b>Mapa ${g.map}</b> ${editBadge(g.edits)}</td><td>${pill(g.win ? 'W' : 'L')}</td>
            <td class="r num dur">${g.min ? mmss(g.min) : '—'}</td><td class="ch">${sideOf(g, true).map(p => mono(p.champ || '?')).join('')}</td>
            <td class="ch hide-sm">${sideOf(g, false).map(p => mono(p.champ || '?')).join('')}</td>
            <td class="r" style="white-space:nowrap">${pencil('edreplay', `data-id="${esc(g.id)}"`, 'Cambiar el rival, la fecha o el tipo')}${BRIDGE ? `<button class="x" data-act="rmsaved" data-id="${esc(g.id)}" title="Quitar del Excel" aria-label="Quitar">×</button>` : ''}</td></tr>`).join('')}`).join('')}
      </tbody></table></div>` : '<p class="note">No hay partidas con ese filtro.</p>'}${openSaved ? `<div class="open-sum">${gameSummary(openSaved, 's' + openSaved.id)}</div>` : ''}` : `<p class="note">Todavía no hay ninguna. ${BRIDGE ? 'Arrastra una replay y pulsa «Guardar en el Excel».' : 'Cuando pegues las primeras, aparecerán aquí en la siguiente actualización.'}</p>`}
    </section>
    ${perRows.length ? `<section class="panel"><div class="panel-head"><h2>Medias en las replays guardadas</h2></div>
      <div class="scroll"><table><thead><tr><th>Jugador</th><th>Rol</th><th class="r">Partidas</th><th class="r">KDA</th><th class="r">CS/min</th><th class="r">Daño/min</th><th class="r">Visión/min</th><th>Más jugados</th></tr></thead><tbody>
      ${perRows.map(o => `<tr><td title="Cuentas: ${esc([...o.accounts].join(', '))}">${esc(o.name)}</td><td class="role">${ROLES[o.role] || esc(o.role)}</td><td class="r num">${o.g}</td><td class="r num">${String(fmt1(Math.round((o.k + o.a) / Math.max(1, o.d) * 10) / 10)).replace('.', ',')}</td>
        <td class="r num">${perMin(o.cs, o.min)}</td><td class="r num">${o.min ? Math.round(o.dmg / o.min) : '—'}</td><td class="r num">${perMin(o.vis, o.min)}</td>
        <td>${Object.entries(o.champs).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([c, n]) => `${champ(c)} <span class="muted num">${n}</span>`).join(' ')}</td></tr>`).join('')}
      </tbody></table></div></section>` : ''}`;
}

// Guardar: el formato nuevo (fila por equipo) necesita el puente actualizado (versión 3); si no se sabe aún, se pregunta
async function saveReplay(g) {
  if (!g.rival.trim()) { toast('Pon antes el rival', true); return; }
  // Si el puente parecía antiguo, se vuelve a preguntar (puede haberse actualizado con la web ya abierta)
  if (live.version < 3) await bridge('read').catch(() => {});
  if (live.version < 3) { toast('Falta actualizar el puente del Excel para guardar con el formato nuevo (ver README).', true); return; }
  if (await save('append', { tab: REPLAY_TAB, rows: replayValues(g) }, `Partida contra ${g.rival} guardada ✓`)) {
    state.replays = state.replays.filter(x => x !== g); rerender();
  }
}

document.addEventListener('change', e => {
  if (e.target.id === 'rofl') { addReplayFiles([...e.target.files]); return; }
  const f = e.target.dataset?.rf;
  if (e.target.id === 'rep-serie') { state.repSerie = e.target.value; state.openGame = null; rerender(); return; }
  if (f) { state.replays[+e.target.dataset.i][f] = e.target.value; rerender(); }
});
document.addEventListener('input', e => { if (e.target.dataset?.rf === 'rival') state.replays[+e.target.dataset.i].rival = e.target.value; });
document.addEventListener('dragover', e => { const z = document.getElementById('rofl-drop'); if (z) { e.preventDefault(); z.classList.add('over'); } });
document.addEventListener('dragleave', e => { if (e.target.id === 'rofl-drop') e.target.classList.remove('over'); });
document.addEventListener('drop', e => { if (document.getElementById('rofl-drop')) { e.preventDefault(); addReplayFiles([...e.dataTransfer.files]); } });
document.addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('tr[data-act="opengame"]')) { e.preventDefault(); e.target.click(); }
});
document.addEventListener('click', e => {
  const t = e.target.closest('[data-act]'); if (!t) return;
  const g = state.replays[+t.dataset.i];
  switch (t.dataset.act) {
    case 'copyrows': copyText(replayRows(g), t); break;
    case 'copyhead': copyText(REPLAY_HEADER.join('\t'), t); break;
    case 'rmreplay': state.replays.splice(+t.dataset.i, 1); rerender(); break;
    case 'swapside': g.us = g.us === '100' ? '200' : '100'; rerender(); break;
    case 'sumtab': state.sumTab[t.dataset.key] = t.dataset.v; rerender(); break;
    case 'opengame': state.openGame = state.openGame === t.dataset.id ? null : t.dataset.id; rerender(); break;
    case 'savereplay': saveReplay(g); break;
    case 'rmsaved':
      if (confirm('¿Quitar esta partida? Se borran sus 12 filas de la pestaña «Replays» del Excel.')) save('remove', { tab: REPLAY_TAB, id: t.dataset.id }, 'Partida quitada ✓');
      break;
  }
});
