// Puente entre la web y el Excel (Google Apps Script). Versión 3.
//
// Solo toca sus dos pestañas, «Replays» y «Desde la web»: las crea si no existen,
// añade filas y quita las que se borran desde la web. Las demás pestañas no se tocan nunca.
//
// Propiedades del script (Configuración del proyecto → Propiedades del script):
//   SHEET_ID  el identificador del Excel (lo que va entre /d/ y /edit en su enlace)
//   TOKEN     la clave del puente (la misma que el secreto BRIDGE_TOKEN de GitHub)
//
// Si cambias este código: Implementar → Gestionar implementaciones → editar (lápiz) → Versión: nueva.

const VERSION = 3;
const TABS = {
  // 12 filas por partida: la de vuestro equipo (fecha, rival, resultado, objetivos, partida…) con sus 5 jugadores debajo,
  // y lo mismo del rival. Las filas de jugadores solo llevan lo suyo. Mismo orden que REPLAY_HEADER en web/live.js
  'Replays': ['Fecha', 'Rival', 'Tipo', 'Duración', 'Equipo', 'Lado', 'Resultado', 'Rol', 'Jugador', 'Campeón', 'Nivel',
    'K', 'M', 'A', 'CS', 'Oro', 'Daño', 'Daño recibido', 'Mitigado', 'Visión', 'Guardianes', 'Quitados', 'Control', 'Daño a torres',
    'CC (s)', 'Muerto (s)', 'Multikill', 'Hechizos', 'Runas', 'Objetos', 'Torres', 'Dragones', 'Barones', 'Larvas', 'Heraldos', 'Inhibidores', 'Partida'],
  'Desde la web': ['ID', 'Cuándo', 'Quién', 'Tipo', 'Para', 'Fecha', 'Campo', 'Valor'],
};
// Columna con el identificador de cada fila (lo que se usa para quitarla)
const ID_COL = { 'Replays': 'Partida', 'Desde la web': 'ID' };
const MAX_ROWS = 60, MAX_TEXT = 2000;

// Aspecto de la pestaña «Replays»
const COLOR = { head: '#1b2331', headText: '#ffffff', text: '#1f2633', line: '#1b2331',
  oursTeam: '#f6d9b5', ours: '#fdf3e7', rivalTeam: '#e4e0f3', rival: '#ffffff',
  win: '#dcf3e7', winText: '#14724c', loss: '#fbe2e0', lossText: '#b3322a' };
const THOUSANDS = ['Oro', 'Daño', 'Daño recibido', 'Mitigado', 'Daño a torres'];
const WIDTHS = { 'Fecha': 82, 'Rival': 140, 'Tipo': 52, 'Duración': 70, 'Equipo': 140, 'Lado': 50, 'Resultado': 80, 'Rol': 46, 'Jugador': 115,
  'Campeón': 100, 'Nivel': 48, 'K': 36, 'M': 36, 'A': 36, 'CS': 46, 'Oro': 62, 'Daño': 62, 'Daño recibido': 72, 'Mitigado': 70, 'Visión': 54,
  'Guardianes': 80, 'Quitados': 66, 'Control': 60, 'Daño a torres': 72, 'CC (s)': 54, 'Muerto (s)': 62, 'Multikill': 74, 'Hechizos': 165,
  'Runas': 270, 'Objetos': 720, 'Torres': 54, 'Dragones': 70, 'Barones': 62, 'Larvas': 54, 'Heraldos': 66, 'Inhibidores': 80, 'Partida': 130 };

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
      head.setBackground(COLOR.head).setFontColor(COLOR.headText).setVerticalAlignment('middle').setHorizontalAlignment('center').setWrap(true);
      sh.setRowHeight(1, 38);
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
    return row;
  });
  // En «Replays» el código de la partida va en la fila de cada equipo (la primera seguro); en el resto, en todas
  if ((name === 'Replays' ? [values[0]] : values).some(row => !String(row[idAt]))) throw new Error('Falta el identificador');
  const sh = tabFor(ss, name);
  const r0 = sh.getLastRow() + 1;
  const range = sh.getRange(r0, 1, values.length, width);
  // Los textos, como texto; los números, como números (para poder sumarlos en el Excel)
  range.setNumberFormats(values.map(row => row.map((v, j) => typeof v !== 'number' ? '@' : THOUSANDS.indexOf(head[j]) >= 0 ? '#,##0' : '0')));
  range.setValues(values);
  if (name === 'Replays') formatGames(sh, r0, values);
}

// Cada partida en un bloque con raya gruesa arriba. La fila de cada equipo, en negrita y con color
// (la vuestra en naranja claro, la del rival en lila) y el resultado en verde o rojo; debajo, sus jugadores en un tono más suave.
function formatGames(sh, r0, values) {
  const head = TABS['Replays'], width = head.length, col = n => head.indexOf(n);
  const ours = values[0][col('Equipo')];
  const fonts = [], backs = [], weights = [];
  let mine = true, lastGame = null;
  values.forEach((row, i) => {
    const isTeam = !String(row[col('Jugador')]);
    let border = null;
    if (isTeam) {
      mine = row[col('Equipo')] === ours;
      border = row[col('Partida')] !== lastGame ? SpreadsheetApp.BorderStyle.SOLID_THICK : SpreadsheetApp.BorderStyle.SOLID;
      lastGame = row[col('Partida')];
    }
    const won = /^v/i.test(row[col('Resultado')]);
    fonts.push(head.map(h => isTeam && h === 'Resultado' ? (won ? COLOR.winText : COLOR.lossText) : COLOR.text));
    backs.push(head.map(h => isTeam ? (h === 'Resultado' ? (won ? COLOR.win : COLOR.loss) : mine ? COLOR.oursTeam : COLOR.rivalTeam)
      : mine ? COLOR.ours : COLOR.rival));
    weights.push(head.map(h => isTeam || (mine && h === 'Jugador') ? 'bold' : 'normal'));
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
  const ids = sh.getRange(2, at + 1, sh.getLastRow() - 1, 1).getDisplayValues().map(r => r[0]);
  // Las filas con ese código y, en «Replays», las de jugadores que van debajo (sin código propio)
  const drop = [];
  let inside = false;
  ids.forEach((v, i) => {
    if (v) inside = v === id;
    else if (name !== 'Replays') inside = false;
    if (inside) drop.push(i + 2);
  });
  // De abajo arriba, por tramos seguidos
  for (let k = drop.length - 1; k >= 0;) {
    let j = k;
    while (j > 0 && drop[j - 1] === drop[j] - 1) j--;
    sh.deleteRows(drop[j], k - j + 1);
    k = j - 1;
  }
}
