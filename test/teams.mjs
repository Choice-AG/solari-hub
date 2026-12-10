// Prueba del reconocimiento de equipos escritos de varias formas (scripts/teams.mjs).
// Nombres inventados, con las mismas formas de escribirlos que se ven en el Excel.
//   node test/teams.mjs
import assert from 'node:assert/strict';
import { sameTeam, canonicalTeams } from '../scripts/teams.mjs';

// El mismo equipo
for (const [a, b] of [
  ['R. Wolvs', 'Red Wolves'],
  ['R. Wolvs 🇪🇸 (ACE)', 'RED WOLVES🔥🐺'],
  ['Blue Fox', 'Blue F Fox'],
  ['Blue Foxes', 'Blue F Fox'],
  ['Blue F.', 'Blue Foxes'],
  ['S Green', 'Solar Green'],
  ['S. Green', 'Solar Green'],
  ['L1onz', 'Lionz'],
  ['Solar Gold  🇪🇸', 'Solar Gold'],
  ['Ironclad', 'Ironclad eSports'],
  ['Storm eSports', 'STORM ESPORTS'],
]) assert.ok(sameTeam(a, b), `${a} = ${b}`);

// Equipos distintos
for (const [a, b] of [
  ['Solar Gold', 'Solar Green'],
  ['Solar eSports', 'Solar Green'],
  ['Pixel Reign', 'PG Ninjas'],
  ['No Mercy', 'Lionz'],
  ['Lime Team', 'Lost Saints'],
  ['GG', 'Grandmas Plus'],
  ['Blue Foxes', 'Blue Dawn'],
  ['Hotel Love', 'Iron Rift'],
  ['S G', 'Solar Green'], // solo iniciales: no basta
  ['Blue D Ravens', 'Blue Dawn'], // la «D» suelta es de otra palabra: le sobra «Ravens»
  ['Blue Dawn', 'Blue D Ravens'],
  ['', 'Solar Green'],
]) assert.ok(!sameTeam(a, b), `${a} ≠ ${b}`);

// Un nombre por equipo: el que más se usa y, si empatan, el más largo; el nuestro no se junta con nadie
const names = ['R. Wolvs', 'Red Wolves', 'Red Wolves', 'Blue Fox', 'Blue F Fox', 'Blue Foxes', 'Blue Foxes', 'Blue Foxes',
  'Solar eSports', 'Solar eSports', 'Solar Green', 'Solar Gold', 'Lime Team'];
const r = canonicalTeams(names, ['Solar eSports']);
assert.equal(r.get('R. Wolvs'), 'Red Wolves');
assert.equal(r.get('Blue Fox'), 'Blue Foxes');
assert.equal(r.get('Blue F Fox'), 'Blue Foxes');
assert.ok(!r.has('Red Wolves') && !r.has('Blue Foxes') && !r.has('Solar Green') && !r.has('Solar Gold') && !r.has('Lime Team') && !r.has('Solar eSports'));
console.log('Equipos: todo ok');
