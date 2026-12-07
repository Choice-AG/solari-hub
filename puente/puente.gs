// Puente entre la web y el Excel (Google Apps Script). Versión 2.
//
// Solo toca sus dos pestañas, «Replays» y «Desde la web»: las crea si no existen,
// añade filas y quita las que se borran desde la web. Las demás pestañas no se tocan nunca.
//
// Propiedades del script (Configuración del proyecto → Propiedades del script):
//   SHEET_ID  el identificador del Excel (lo que va entre /d/ y /edit en su enlace)
//   TOKEN     la clave del puente (la misma que el secreto BRIDGE_TOKEN de GitHub)
//
// Si cambias este código: Implementar → Gestionar implementaciones → editar (lápiz) → Versión: nueva.

const VERSION = 2;
const TABS = {
  // Una fila por jugador y partida (10 por partida: primero vuestro equipo). Mismo orden que REPLAY_HEADER en web/live.js
  'Replays': ['Fecha', 'Rival', 'Tipo', 'Duración', 'Equipo', 'Lado', 'Resultado', 'Rol', 'Jugador', 'Campeón', 'Nivel',
    'K', 'M', 'A', 'CS', 'Oro', 'Daño', 'Daño recibido', 'Mitigado', 'Visión', 'Guardianes', 'Quitados', 'Control', 'Daño a torres',
    'CC (s)', 'Muerto (s)', 'Multikill', 'Hechizos', 'Runas', 'Objetos', 'Torres', 'Dragones', 'Barones', 'Larvas', 'Heraldos', 'Inhibidores', 'Partida'],
  'Desde la web': ['ID', 'Cuándo', 'Quién', 'Tipo', 'Para', 'Fecha', 'Campo', 'Valor'],
};
// Columna con el identificador de cada fila (lo que se usa para quitarla)
const ID_COL = { 'Replays': 'Partida', 'Desde la web': 'ID' };
const MAX_ROWS = 60, MAX_TEXT = 2000;

// Aspecto de la pestaña «Replays»
const COLOR = { head: '#1b2331', headText: '#ffffff', text: '#1f2633', repeat: '#a3acbd', ours: '#fdf1e3', line: '#1b2331',
  win: '#dcf3e7', winText: '#14724c', loss: '#fbe2e0', lossText: '#b3322a' };
const GAME_COLS = ['Fecha', 'Rival', 'Tipo', 'Duración', 'Partida'];                 // iguales en las 10 filas
const TEAM_COLS = ['Equipo', 'Lado', 'Torres', 'Dragones', 'Barones', 'Larvas', 'Heraldos', 'Inhibidores']; // iguales en las 5 de cada equipo
const THOUSANDS = ['Oro', 'Daño', 'Daño recibido', 'Mitigado', 'Daño a torres'];
const WIDTHS = { 'Fecha': 82, 'Rival': 140, 'Tipo': 50, 'Duración': 66, 'Equipo': 140, 'Lado': 48, 'Resultado': 76, 'Rol': 44, 'Jugador': 130,
  'Campeón': 100, 'Multikill': 80, 'Hechizos': 150, 'Runas': 210, 'Objetos': 520, 'Partida': 140 };

function doPost(e) {
  let out;
  try {
    const req = JSON.parse(e.postData.contents);
    const props = PropertiesService.getScriptProperties();
    const token = props.getProperty('TOKEN');
    if (!token || token.length < 32 || req.token !== token) throw new Error('Clave del puente incorrecta');
    const ss = SpreadsheetApp.openById(props.getProperty('SHEET_ID'));
    if (req.action !== 'read' && !TABS[req.tab]) throw new Error('Pestaña no permitida');
    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      if (req.action === 'append') append(ss, req.tab, req.rows);
      else if (req.action === 'remove') remove(ss, req.tab, String(req.id || ''));
      else if (req.action !== 'read') throw new Error('Acción desconocida');
      SpreadsheetApp.flush();
      out = { version: VERSION, tabs: readAll(ss) };
    } finally { lock.releaseLock(); }
  } catch (err) {
    out = { version: VERSION, error: String(err && err.message || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function readAll(ss) {
  const out = {};
  Object.keys(TABS).forEach(name => {
    const sh = ss.getSheetByName(name);
    out[name] = sh && sh.getLastRow() ? sh.getDataRange().getDisplayValues() : [];
  });
  return out;
}

function tabFor(ss, name) {
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name, ss.getSheets().length); // al final, detrás de las del coach
    const head = sh.getRange(1, 1, 1, TABS[name].length).setValues([TABS[name]]).setFontWeight('bold');
    sh.setFrozenRows(1);
    if (name === 'Replays') {
      head.setBackground(COLOR.head).setFontColor(COLOR.headText).setVerticalAlignment('middle');
      sh.setRowHeight(1, 28);
      TABS[name].forEach((h, i) => sh.setColumnWidth(i + 1, WIDTHS[h] || 64));
    }
    return sh;
  }
  // No escribir encima de una pestaña con otras columnas (por ejemplo, la cabecera antigua de «Replays»)
  const width = TABS[name].length;
  const head = sh.getRange(1, 1, 1, Math.max(width, sh.getLastColumn() || 1)).getDisplayValues()[0];
  if (TABS[name].some((h, i) => String(head[i]).trim() !== h)) throw new Error('La pestaña «' + name + '» tiene otras columnas: hay que ponerle la cabecera nueva');
  return sh;
}

// Texto tal cual (que «2-1» no se convierta en fecha) y sin fórmulas
function clean(v) {
  if (typeof v === 'number' && isFinite(v)) return v;
  let s = String(v == null ? '' : v).slice(0, MAX_TEXT);
  if (/^[=+\-@]/.test(s)) s = "'" + s;
  return s;
}

function append(ss, name, rows) {
  const head = TABS[name], width = head.length, idAt = head.indexOf(ID_COL[name]);
  if (!Array.isArray(rows) || !rows.length || rows.length > MAX_ROWS) throw new Error('Filas no válidas');
  const values = rows.map(r => {
    if (!Array.isArray(r) || r.length > width) throw new Error('Fila no válida');
    const row = r.map(clean);
    while (row.length < width) row.push('');
    if (!String(row[idAt])) throw new Error('Falta el identificador');
    return row;
  });
  const sh = tabFor(ss, name);
  const r0 = sh.getLastRow() + 1;
  const range = sh.getRange(r0, 1, values.length, width);
  // Los textos, como texto; los números, como números (para poder sumarlos en el Excel)
  range.setNumberFormats(values.map(row => row.map((v, j) => typeof v !== 'number' ? '@' : THOUSANDS.indexOf(head[j]) >= 0 ? '#,##0' : '0')));
  range.setValues(values);
  if (name === 'Replays') formatGames(sh, r0, values);
}

// Cada partida en un bloque: raya gruesa arriba, vuestras filas resaltadas, resultado en verde o rojo
// y en gris lo que se repite (para que salte a la vista lo que cambia de un jugador a otro)
function formatGames(sh, r0, values) {
  const head = TABS['Replays'], width = head.length, col = n => head.indexOf(n);
  const ours = values[0][col('Equipo')];
  const fonts = [], backs = [], weights = [];
  values.forEach((row, i) => {
    const prev = values[i - 1], sameGame = prev && prev[col('Partida')] === row[col('Partida')];
    const sameTeam = sameGame && prev[col('Equipo')] === row[col('Equipo')];
    const mine = row[col('Equipo')] === ours;
    fonts.push(head.map(h => (sameGame && GAME_COLS.indexOf(h) >= 0) || (sameTeam && TEAM_COLS.indexOf(h) >= 0) ? COLOR.repeat
      : h === 'Resultado' ? (/^v/i.test(row[col(h)]) ? COLOR.winText : COLOR.lossText) : COLOR.text));
    backs.push(head.map(h => h === 'Resultado' ? (/^v/i.test(row[col(h)]) ? COLOR.win : COLOR.loss) : mine ? COLOR.ours : '#ffffff'));
    weights.push(head.map(h => h === 'Resultado' || (mine && h === 'Jugador') ? 'bold' : 'normal'));
    const border = !sameGame ? SpreadsheetApp.BorderStyle.SOLID_THICK : !sameTeam ? SpreadsheetApp.BorderStyle.SOLID : null;
    if (border) sh.getRange(r0 + i, 1, 1, width).setBorder(true, null, null, null, null, null, COLOR.line, border);
  });
  sh.getRange(r0, 1, values.length, width).setFontColors(fonts).setBackgrounds(backs).setFontWeights(weights).setVerticalAlignment('middle');
}

function remove(ss, name, id) {
  if (!id) throw new Error('Falta el identificador');
  const sh = ss.getSheetByName(name);
  if (!sh || sh.getLastRow() < 2) return;
  const at = sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0].map(h => String(h).trim()).indexOf(ID_COL[name]);
  if (at < 0) throw new Error('La pestaña «' + name + '» no tiene la columna ' + ID_COL[name]);
  const ids = sh.getRange(2, at + 1, sh.getLastRow() - 1, 1).getDisplayValues();
  for (let i = ids.length - 1; i >= 0; i--) if (ids[i][0] === id) sh.deleteRow(i + 2);
}
