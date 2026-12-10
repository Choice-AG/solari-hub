// El mismo equipo escrito de varias formas: «R. Wolvs» y «Red Wolves», «Blue Fox» y «Blue F Fox»,
// «G Lions» y «Green Lions», «L1ons» y «Lions». Lo usan el build (para dar a cada equipo un solo nombre)
// y la página (para reconocer lo que se apunta desde la web). Sin imports: se copia tal cual dentro de la página.

// Palabras sin tildes ni signos: «R. Wolvs 🇪🇸» → ['r', 'wolvs']
export function teamWords(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
}
// Como mucho una letra de diferencia (una errata: «wolvs» / «wolves»)
function oneTypo(x, y) {
  if (Math.abs(x.length - y.length) > 1) return false;
  let i = 0, j = 0, e = 0;
  while (i < x.length && j < y.length) {
    if (x[i] === y[j]) { i++; j++; continue; }
    if (++e > 1) return false;
    if (x.length > y.length) i++; else if (y.length > x.length) j++; else { i++; j++; }
  }
  return e + (x.length - i) + (y.length - j) <= 1;
}
// ¿Son el mismo equipo? La primera palabra tiene que coincidir (o ser su inicial: «R.» = «Red») y el resto
// de palabras del nombre corto tiene que aparecer, en orden, en el largo. Al menos una palabra de 4+ letras
// tiene que coincidir entera (o con una errata), para no juntar equipos solo por las iniciales.
// Si una palabra solo encaja con una inicial suelta («Dragons» con la «D» de «Azure D Imserso») y al nombre largo
// le sobra una palabra entera («Imserso»), son equipos distintos: esa inicial es de otra cosa.
export function sameTeam(a, b) {
  const A = teamWords(a), B = teamWords(b);
  if (!A.length || !B.length) return false;
  if (A.join('') === B.join('')) return true;
  const [s, l] = A.length <= B.length ? [A, B] : [B, A];
  const full = (x, y) => x === y || (x.length >= 5 && y.length >= 5 && oneTypo(x, y));
  const fits = (x, y) => full(x, y) || y.startsWith(x) || x.startsWith(y);
  if (!fits(s[0], l[0])) return false;
  let strong = full(s[0], l[0]) && s[0].length >= 4, j = 1;
  const used = new Set([0]);
  let initial = !full(s[0], l[0]) && Math.min(s[0].length, l[0].length) === 1;
  for (const w of s.slice(1)) {
    // Antes una palabra entera más adelante que una inicial aquí («Blue Fox» con «Blue F Fox»)
    let k = j;
    while (k < l.length && !full(w, l[k])) k++;
    if (k === l.length) { k = j; while (k < l.length && !fits(w, l[k])) k++; }
    if (k === l.length) return false;
    if (full(w, l[k]) && w.length >= 4) strong = true;
    else if (Math.min(w.length, l[k].length) === 1) initial = true;
    used.add(k);
    j = k + 1;
  }
  if (initial && l.some((w, i) => !used.has(i) && w.length >= 4)) return false;
  return strong;
}

// Un nombre por equipo: de cada grupo de nombres que son el mismo equipo, el que más se usa (y, si empatan, el más largo).
// `names`: todos los nombres tal y como aparecen (con repeticiones). `keep`: nombres que no se juntan con nadie (el nuestro).
// Devuelve Map(nombre → nombre elegido) solo con los que cambian.
export function canonicalTeams(names, keep = []) {
  const count = new Map();
  names.filter(Boolean).forEach(n => count.set(n, (count.get(n) || 0) + 1));
  const order = [...count.keys()].sort((a, b) => count.get(b) - count.get(a) || b.length - a.length);
  const groups = [];
  for (const n of order) {
    if (keep.some(k => teamWords(k).join('') === teamWords(n).join(''))) continue;
    const g = groups.find(g => g.some(m => sameTeam(m, n)));
    if (g) g.push(n); else groups.push([n]);
  }
  const out = new Map();
  for (const g of groups) for (const n of g.slice(1)) out.set(n, g[0]);
  return out;
}
