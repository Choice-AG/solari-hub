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
const VIEWS = new Function('D', `${champs}\n${hooked}\nreturn startApp(D);`)(D);
let bad = 0;
for (const [k, f] of Object.entries(VIEWS)) {
  const out = f();
  const broken = /undefined|NaN/.test(out.replace(/data-[a-z]+=/g, ''));
  if (broken) bad++;
  console.log(k.padEnd(15), String(out.length).padStart(6), broken ? 'TIENE undefined/NaN' : 'ok');
}
process.exit(bad ? 1 : 0);
