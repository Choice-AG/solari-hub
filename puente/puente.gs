// Puente entre la web y el Excel (Google Apps Script).
//
// Solo toca sus dos pestañas, «Replays» y «Desde la web»: las crea si no existen,
// añade filas y quita las que se borran desde la web. Las demás pestañas no se tocan nunca.
//
// Propiedades del script (Configuración del proyecto → Propiedades del script):
//   SHEET_ID  el identificador del Excel (lo que va entre /d/ y /edit en su enlace)
//   TOKEN     la clave del puente (la misma que el secreto BRIDGE_TOKEN de GitHub)

const TABS = {
  'Replays': ['Partida', 'Fecha', 'Rival', 'Tipo', 'Lado', 'Resultado', 'Duración', 'Equipo', 'Jugador', 'Rol', 'Campeón', 'K', 'M', 'A', 'CS', 'Oro', 'Daño', 'Visión'],
  'Desde la web': ['ID', 'Cuándo', 'Quién', 'Tipo', 'Para', 'Fecha', 'Campo', 'Valor'],
};
const MAX_ROWS = 60, MAX_TEXT = 2000;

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
      out = { tabs: readAll(ss) };
    } finally { lock.releaseLock(); }
  } catch (err) {
    out = { error: String(err && err.message || err) };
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
    sh.getRange(1, 1, 1, TABS[name].length).setValues([TABS[name]]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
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
  const width = TABS[name].length;
  if (!Array.isArray(rows) || !rows.length || rows.length > MAX_ROWS) throw new Error('Filas no válidas');
  const values = rows.map(r => {
    if (!Array.isArray(r) || r.length > width) throw new Error('Fila no válida');
    const row = r.map(clean);
    while (row.length < width) row.push('');
    return row;
  });
  if (!String(values[0][0])) throw new Error('Falta el identificador');
  const sh = tabFor(ss, name);
  const r0 = sh.getLastRow() + 1;
  const range = sh.getRange(r0, 1, values.length, width);
  // Los textos, como texto; los números, como números (para poder sumarlos en el Excel)
  const texts = [];
  values.forEach((row, i) => row.forEach((v, j) => { if (typeof v !== 'number') texts.push(range.getCell(i + 1, j + 1).getA1Notation()); }));
  if (texts.length) sh.getRangeList(texts).setNumberFormat('@');
  range.setValues(values);
}

function remove(ss, name, id) {
  if (!id) throw new Error('Falta el identificador');
  const sh = ss.getSheetByName(name);
  if (!sh || sh.getLastRow() < 2) return;
  const ids = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getDisplayValues();
  for (let i = ids.length - 1; i >= 0; i--) if (ids[i][0] === id) sh.deleteRow(i + 2);
}
