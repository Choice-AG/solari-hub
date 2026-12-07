// Prueba sin navegador: abre dist/index.html con la contraseña, descifra los datos
// y pinta todas las secciones buscando «undefined» o «NaN».
//   SITE_PASSWORD=... node test/check.mjs
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { webcrypto as crypto } from 'node:crypto';

const html = await readFile(new URL('../dist/index.html', import.meta.url), 'utf8');
const P = JSON.parse(html.match(/<script id="payload" type="application\/json">([\s\S]*?)<\/script>/)[1]);
const b64 = s => Buffer.from(s, 'base64');
const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(process.env.SITE_PASSWORD), 'PBKDF2', false, ['deriveBits']);
const raw = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: b64(P.salt), iterations: P.iter }, base, 256);
const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
const D = JSON.parse(gunzipSync(Buffer.from(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(P.iv) }, key, b64(P.ct)))));
console.log('Descifrado OK. Series:', D.SERIES.length, '· avisos:', D.WARNINGS.length);

// Contraseña incorrecta: tiene que fallar
try {
  const bad = await crypto.subtle.importKey('raw', new TextEncoder().encode('otra-cosa-distinta'), 'PBKDF2', false, ['deriveBits']);
  const r2 = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: b64(P.salt), iterations: P.iter }, bad, 256);
  await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(P.iv) }, await crypto.subtle.importKey('raw', r2, 'AES-GCM', false, ['decrypt']), b64(P.ct));
  console.error('ERROR: se ha descifrado con una contraseña incorrecta'); process.exit(1);
} catch { console.log('Contraseña incorrecta rechazada OK'); }

if (/"SERIES"|Solari Purple/.test(html)) { console.error('ERROR: hay datos sin cifrar en el HTML'); process.exit(1); }

const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
const app = scripts.find(s => s.includes('function startApp'));
const champs = scripts.find(s => s.includes('const champName')); // lista de campeones que usan las replays
const el = () => ({ innerHTML: '', textContent: '', setAttribute() {}, getAttribute: () => '#x', addEventListener() {} });
globalThis.document = { querySelectorAll: () => [], getElementById: el, addEventListener() {}, querySelector: () => null };
globalThis.window = { addEventListener() {}, scrollY: 0, scrollTo() {} };
globalThis.location = { hash: '' };
Object.defineProperty(globalThis, 'localStorage', { value: { getItem: () => null, setItem() {}, removeItem() {} }, configurable: true });
// startApp define VIEWS dentro; la ejecutamos con un gancho para sacar las vistas
const hooked = app.replace(/\n}\s*$/, '\nreturn VIEWS;\n}');
let bad = 0;
function run(data, label) {
  const VIEWS = new Function('D', `${champs}\n${hooked}\nreturn startApp(D);`)(data);
  for (const [k, f] of Object.entries(VIEWS)) {
    const out = f();
    const broken = /undefined|NaN/.test(out.replace(/data-[a-z]+=/g, ''));
    if (broken) bad++;
    console.log((label + k).padEnd(28), String(out.length).padStart(6), broken ? 'TIENE undefined/NaN' : 'ok');
  }
}
run(D, '');
// Otra vez con cambios hechos desde la web (series nuevas con el formato de antes y el de ahora, y un tipo cambiado):
// así se prueba también lo que la página hace al arrancar con lo que hay en «Desde la web»
const s0 = D.SERIES[0];
const dmy = iso => iso.split('-').reverse().join('/');
const webRows = [['ID', 'Cuándo', 'Quién', 'Tipo', 'Para', 'Fecha', 'Campo', 'Valor'],
  ['t1', '07/12/2026 10:00', 'Prueba', 'Resultado', 'Equipo Viejo', '01/12/2026', 'BO3 ACE', '2-1'],
  ['t2', '07/12/2026 10:01', 'Prueba', 'Resultado', 'Equipo Nuevo', '02/12/2026', 'Fearless BO3 | Copa de Navidad', '1-2'],
  ['t3', '07/12/2026 10:02', 'Prueba', 'Serie', s0.r, dmy(s0.d), 'Tipo', 'Torneo <b>raro</b>'],
  ['t4', '07/12/2026 10:03', 'Prueba', 'Serie', s0.r, dmy(s0.d), 'Formato', 'bo 5']];
run({ ...D, SHEET_WEB: { ...D.SHEET_WEB, 'Desde la web': webRows } }, 'con cambios web · ');
// Fichas de equipos con solo op.gg (sin fichas del Excel, la primera que se abre es una de esas), con y sin datos de Riot
if (D.OPGG?.length) {
  const only = { ...D, SCOUT: [] };
  const out = new Function('D', `${champs}\n${hooked}\nreturn startApp(D);`)(only).rivales();
  if (!out.includes('Sin ficha de scouting en el Excel')) { console.error('ERROR: no sale la ficha de op.gg'); bad++; }
  run(only, 'solo op.gg · ');
  run({ ...only, OPGG: D.OPGG.map(o => ({ ...o, riot: undefined })) }, 'op.gg sin Riot · ');
}
process.exit(bad ? 1 : 0);
