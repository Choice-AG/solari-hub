// Lee el Excel con una cuenta de servicio de Google (solo lectura).
// La clave de la cuenta llega en la variable de entorno GOOGLE_SERVICE_ACCOUNT (el JSON entero).
import { createSign } from 'node:crypto';

export const TABS = [
  'Calendario', 'Horarios semanales', 'Soloq', 'LKK', 'Playoffs LKK', 'Rival LKK', 'ACE', 'Rival ACE', 'Scrims',
  'Champ Pool', 'Meta Comp', 'Datos Scrims', 'Matchups', 'Datos Ligas', 'Karkup', 'Tier Players',
  // Pestañas de la web (las escribe el puente; la web las vuelve a leer al momento)
  'Replays', 'Desde la web',
];
// Colores que significan algo: disponibilidad en «Horarios semanales»; en las fichas, lo bien que llevamos cada campeón del pool
const COLOR_TABS = { 'Horarios semanales': 'A1:L80', 'Rival LKK': 'A1:W120', 'Rival ACE': 'A1:W120', 'Scrims': 'A1:W120' };
const LINK_TABS = ['Rival ACE', 'Rival LKK', 'Scrims'];
const GRID_LINK_TABS = { LKK: 'A1:Z40' };

const b64url = x => Buffer.from(x).toString('base64url');

async function accessToken(creds) {
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64url(JSON.stringify({
    iss: creds.client_email, scope: 'https://www.googleapis.com/auth/spreadsheets.readonly',
    aud: creds.token_uri || 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
  }));
  const sig = createSign('RSA-SHA256').update(`${head}.${claim}`).sign(creds.private_key, 'base64url');
  const res = await fetch(creds.token_uri || 'https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claim}.${sig}` }),
  });
  if (!res.ok) throw new Error(`Google no ha dado acceso (${res.status}): ${await res.text()}`);
  return (await res.json()).access_token;
}

export async function fetchSheet(spreadsheetId, credsJson) {
  if (!spreadsheetId) throw new Error('Falta SHEET_ID (el identificador del Excel, lo que va entre /d/ y /edit en su enlace).');
  if (!credsJson) throw new Error('Falta GOOGLE_SERVICE_ACCOUNT (el JSON de la cuenta de servicio).');
  const creds = JSON.parse(credsJson);
  const token = await accessToken(creds);
  // Si Google falla un momento (429 o 5xx), se reintenta hasta 4 veces esperando cada vez más (5, 10, 20, 40 s)
  const api = async path => {
    let res;
    for (let tries = 0; ; tries++) {
      res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}${path}`, { headers: { authorization: `Bearer ${token}` } });
      if (!(res.status === 429 || res.status >= 500) || tries >= 4) break;
      console.warn(`Google responde ${res.status} al leer el Excel: lo vuelvo a intentar.`);
      await new Promise(r => setTimeout(r, 5000 * 2 ** tries));
    }
    if (res.status === 403 || res.status === 404) throw new Error(`Sin acceso al Excel (${res.status}). ¿Está compartido con ${creds.client_email} como lector?`);
    if (!res.ok) throw new Error(`Error leyendo el Excel (${res.status}): ${await res.text()}`);
    return res.json();
  };
  const meta = await api('?fields=sheets.properties.title');
  const present = meta.sheets.map(s => s.properties.title);
  const wanted = TABS.filter(t => present.includes(t));
  const q = new URLSearchParams({ valueRenderOption: 'FORMATTED_VALUE', majorDimension: 'ROWS' });
  wanted.forEach(t => q.append('ranges', `'${t.replace(/'/g, "''")}'`));
  const vals = await api(`/values:batchGet?${q}`);
  const tabs = {};
  vals.valueRanges.forEach((vr, i) => { tabs[wanted[i]] = vr.values || []; });

  const colors = {};
  for (const [tab, range] of Object.entries(COLOR_TABS)) {
    if (!present.includes(tab)) continue;
    const cq = new URLSearchParams({ ranges: `'${tab}'!${range}`, fields: 'sheets(data(startRow,startColumn,rowData(values(effectiveFormat(backgroundColor)))))' });
    const data = (await api(`?${cq}`)).sheets?.[0]?.data?.[0] || {};
    const r0 = data.startRow || 0, c0 = data.startColumn || 0, grid = [];
    (data.rowData || []).forEach((row, i) => {
      grid[r0 + i] = [];
      (row.values || []).forEach((v, j) => {
        const bg = v.effectiveFormat?.backgroundColor;
        grid[r0 + i][c0 + j] = bg ? '#' + ['red', 'green', 'blue'].map(k => Math.round((bg[k] || 0) * 255).toString(16).padStart(2, '0')).join('') : null;
      });
    });
    colors[tab] = grid;
  }

  // Enlace de op.gg de cada ficha de rival (la celda «Opgg» dice «Link»; el enlace va debajo): lleva los Riot ID de sus jugadores
  // En «LKK», un enlace de op.gg por equipo junto a su nombre: ahí se guardan todos, con su celda.
  const links = {}, linkGrids = {};
  const linkTabs = [...LINK_TABS, ...Object.keys(GRID_LINK_TABS)].filter(t => present.includes(t));
  if (linkTabs.length) {
    try {
      const lq = new URLSearchParams({ fields: 'sheets(properties.title,data(startRow,startColumn,rowData(values(hyperlink))))' });
      linkTabs.forEach(t => lq.append('ranges', `'${t}'!${GRID_LINK_TABS[t] || 'A1:H8'}`));
      for (const s of (await api(`?${lq}`)).sheets || []) {
        const title = s.properties.title;
        if (GRID_LINK_TABS[title]) {
          const grid = [];
          for (const d of s.data || []) (d.rowData || []).forEach((r, i) => (r.values || []).forEach((v, j) => {
            if (v.hyperlink) (grid[(d.startRow || 0) + i] ||= [])[(d.startColumn || 0) + j] = v.hyperlink;
          }));
          linkGrids[title] = grid;
          continue;
        }
        const urls = (s.data || []).flatMap(d => (d.rowData || []).flatMap(r => (r.values || []).map(v => v.hyperlink))).filter(Boolean);
        const opgg = urls.find(u => /op\.gg/i.test(u));
        if (opgg) links[title] = opgg;
      }
    } catch (e) { console.warn('Aviso: no he podido leer los enlaces de op.gg (' + e.message + ')'); }
  }
  return { fetchedAt: new Date().toISOString(), tabs, colors, links, linkGrids };
}
