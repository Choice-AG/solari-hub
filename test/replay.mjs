// Lee una o varias replays (.rofl) con el mismo código que la web y muestra las filas para el Excel.
//   node test/replay.mjs "C:\...\League of Legends\Replays\EUW1-123.rofl"
import { readFile, stat } from 'node:fs/promises';
import { basename } from 'node:path';

const root = new URL('..', import.meta.url);
const champsJs = (await readFile(new URL('scripts/champions.mjs', root), 'utf8')).replace(/^export /gm, '');
const replaysJs = await readFile(new URL('web/replays.js', root), 'utf8');
const stub = `
  const norm = s => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const isoOf = d => \`\${d.getFullYear()}-\${String(d.getMonth() + 1).padStart(2, '0')}-\${String(d.getDate()).padStart(2, '0')}\`;
  const TEAM = 'Solari eSports', SERIES = [], EVENTS = [], REPLAYS = [], state = {};
  const PLAYERS = JSON.parse(process.env.PLAYERS), KARKUP = { players: [] };
  const document = { addEventListener() {} };`;
const run = new Function('File', 'process', `${champsJs}\nconst champName = champ;\n${stub}\n${replaysJs}\nreturn { readReplay, replayRows, sideOf };`);
process.env.PLAYERS = JSON.stringify(JSON.parse(await readFile(new URL('config.json', root), 'utf8')).players);
const R = run(File, process);
for (const path of process.argv.slice(2)) {
  const f = new File([await readFile(path)], basename(path), { lastModified: (await stat(path)).mtimeMs });
  const g = await R.readReplay(f);
  console.log(`${g.id} · ${g.date} · ${g.min} min · nuestro lado: ${g.us === '100' ? 'azul' : 'rojo'} · ${R.sideOf(g, true)[0]?.win ? 'victoria' : 'derrota'}`);
  console.log(R.replayRows(g));
}
