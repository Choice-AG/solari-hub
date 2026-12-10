// Nombres oficiales de campeones, para unificar cómo se escriben en el Excel
// («LEE SIN», «LeeSin», «lee», «Kaisa», «T. FATE»… → «Lee Sin», «Kai'Sa», «Twisted Fate»).
// Si sale un campeón nuevo que no está aquí, se muestra tal cual con mayúscula inicial.
export const CHAMPIONS = [
  'Aatrox', 'Ahri', 'Akali', 'Akshan', 'Alistar', 'Ambessa', 'Amumu', 'Anivia', 'Annie', 'Aphelios', 'Ashe',
  'Aurelion Sol', 'Aurora', 'Azir', 'Bard', "Bel'Veth", 'Blitzcrank', 'Brand', 'Braum', 'Briar', 'Caitlyn',
  'Camille', 'Cassiopeia', "Cho'Gath", 'Corki', 'Darius', 'Diana', 'Dr. Mundo', 'Draven', 'Ekko', 'Elise',
  'Evelynn', 'Ezreal', 'Fiddlesticks', 'Fiora', 'Fizz', 'Galio', 'Gangplank', 'Garen', 'Gnar', 'Gragas',
  'Graves', 'Gwen', 'Hecarim', 'Heimerdinger', 'Hwei', 'Illaoi', 'Irelia', 'Ivern', 'Janna', 'Jarvan IV',
  'Jax', 'Jayce', 'Jhin', 'Jinx', "K'Sante", "Kai'Sa", 'Kalista', 'Karma', 'Karthus', 'Kassadin',
  'Katarina', 'Kayle', 'Kayn', 'Kennen', "Kha'Zix", 'Kindred', 'Kled', "Kog'Maw", 'LeBlanc', 'Lee Sin',
  'Leona', 'Lillia', 'Lissandra', 'Locke', 'Lucian', 'Lulu', 'Lux', 'Malphite', 'Malzahar', 'Maokai',
  'Master Yi', 'Mel', 'Milio', 'Miss Fortune', 'Mordekaiser', 'Morgana', 'Naafiri', 'Nami', 'Nasus',
  'Nautilus', 'Neeko', 'Nidalee', 'Nilah', 'Nocturne', 'Nunu & Willump', 'Olaf', 'Orianna', 'Ornn',
  'Pantheon', 'Poppy', 'Pyke', 'Qiyana', 'Quinn', 'Rakan', 'Rammus', "Rek'Sai", 'Rell', 'Renata Glasc',
  'Renekton', 'Rengar', 'Riven', 'Rumble', 'Ryze', 'Samira', 'Sejuani', 'Senna', 'Seraphine', 'Sett',
  'Shaco', 'Shen', 'Shyvana', 'Singed', 'Sion', 'Sivir', 'Skarner', 'Smolder', 'Sona', 'Soraka', 'Swain',
  'Sylas', 'Syndra', 'Tahm Kench', 'Taliyah', 'Talon', 'Taric', 'Teemo', 'Thresh', 'Tristana', 'Trundle',
  'Tryndamere', 'Twisted Fate', 'Twitch', 'Udyr', 'Urgot', 'Varus', 'Vayne', 'Veigar', "Vel'Koz", 'Vex',
  'Vi', 'Viego', 'Viktor', 'Vladimir', 'Volibear', 'Warwick', 'Wukong', 'Xayah', 'Xerath', 'Xin Zhao',
  'Yasuo', 'Yone', 'Yorick', 'Yunara', 'Yuumi', 'Zaahen', 'Zac', 'Zed', 'Zeri', 'Ziggs', 'Zilean', 'Zoe', 'Zyra',
];

// Abreviaturas y erratas que aparecen en el Excel
const ALIASES = {
  lb: 'LeBlanc', gp: 'Gangplank', ww: 'Warwick', tk: 'Tahm Kench', tkench: 'Tahm Kench', mf: 'Miss Fortune',
  tf: 'Twisted Fate', tfate: 'Twisted Fate', asol: 'Aurelion Sol', mundo: 'Dr. Mundo', drmundo: 'Dr. Mundo',
  j4: 'Jarvan IV', jarvan: 'Jarvan IV', nunu: 'Nunu & Willump', renata: 'Renata Glasc', yi: 'Master Yi',
  drius: 'Darius', kz: "Kha'Zix", khazix: "Kha'Zix", kaisa: "Kai'Sa", cho: "Cho'Gath", reksai: "Rek'Sai",
  belveth: "Bel'Veth", monkeyking: 'Wukong', fiddlesticks: 'Fiddlesticks', ksante: "K'Sante", velkoz: "Vel'Koz", kogmaw: "Kog'Maw", xin: 'Xin Zhao', lix: 'Lux',
};

export const normKey = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const BY_KEY = new Map(CHAMPIONS.map(c => [normKey(c), c]));

const titleCase = s => s.toLowerCase().replace(/(^|[\s'.-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());

// Quita marcas del Excel («EZREAL* (4)», «GNAR🔥», «AMBESSA?») y devuelve el nombre oficial
export function cleanChampText(raw) {
  return String(raw ?? '').replace(/\(\d+\)/g, '').replace(/[*?!]/g, '').replace(/\p{Extended_Pictographic}|️/gu, '').trim();
}

function oneEdit(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

export function champ(raw) {
  const text = cleanChampText(raw);
  if (!text) return '';
  const k = normKey(text);
  if (BY_KEY.has(k)) return BY_KEY.get(k);
  if (ALIASES[k]) return ALIASES[k];
  // «lee» → Lee Sin, «vlad» → Vladimir: prefijo que solo encaja con un campeón
  if (k.length >= 3) {
    const hits = CHAMPIONS.filter(c => normKey(c).startsWith(k));
    if (hits.length === 1) return hits[0];
  }
  // Una letra de diferencia («Braun» → Braum)
  if (k.length >= 5) {
    const hits = CHAMPIONS.filter(ch => oneEdit(normKey(ch), k));
    if (hits.length === 1) return hits[0];
  }
  if (k.length === 2) { const hits = CHAMPIONS.filter(c => normKey(c) === k); if (hits.length === 1) return hits[0]; }
  return titleCase(text);
}

export const isChamp = raw => { const k = normKey(cleanChampText(raw)); return BY_KEY.has(k) || !!ALIASES[k]; };
