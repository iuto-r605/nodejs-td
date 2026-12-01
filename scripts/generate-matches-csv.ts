/**
 * Génère un historique de matchs au format CSV (TD5).
 *
 *   pnpm generate:csv --lines 100000 --players 500 --out data/matches.csv
 *   options : --invalid 0.001 (proportion de lignes invalides), --seed 42
 *
 * Chaque joueur a un niveau caché ; le résultat de chaque match est tiré au sort
 * selon ce niveau. Le fichier est écrit en stream (avec gestion de la backpressure).
 * Vous n'avez pas besoin de modifier ce fichier.
 */
import { createWriteStream } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { once } from 'node:events';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    lines: { type: 'string', default: '100000' },
    players: { type: 'string', default: '500' },
    out: { type: 'string', default: 'data/matches.csv' },
    invalid: { type: 'string', default: '0.001' },
    seed: { type: 'string', default: '42' },
  },
});

const lines = Number(values.lines);
const playerCount = Number(values.players);
const invalidRate = Number(values.invalid);
const out = values.out;
if (!Number.isInteger(lines) || lines < 1 || !Number.isInteger(playerCount) || playerCount < 2) {
  console.error('Usage : generate-matches-csv --lines N --players P --out fichier.csv');
  process.exit(1);
}

// Générateur pseudo-aléatoire reproductible (mulberry32).
let state = Number(values.seed) >>> 0;
function random(): number {
  state = (state + 0x6d2b79f5) >>> 0;
  let t = state;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function gaussian(): number {
  const u = 1 - random();
  const v = random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

const players = Array.from({ length: playerCount }, (_, i) => ({
  name: `joueur_${String(i + 1).padStart(String(playerCount).length, '0')}`,
  level: 1500 + 300 * gaussian(),
}));

const INVALID_LINES = ['joueur_x,,1,2025-01-01T00:00:00.000Z', 'a,b,2,2025-01-01T00:00:00.000Z', 'ligne,cassée', 'a,a,1,2025-01-01T00:00:00.000Z', 'a,b,1,pas-une-date'];

await mkdir(dirname(out), { recursive: true });
const stream = createWriteStream(out, 'utf8');
const start = Date.UTC(2025, 0, 1);
const step = Math.max(1, Math.floor((365 * 24 * 3600 * 1000) / lines));

async function write(chunk: string): Promise<void> {
  if (!stream.write(chunk)) await once(stream, 'drain'); // backpressure
}

await write('playerA,playerB,scoreA,playedAt\n');
for (let i = 0; i < lines; i++) {
  if (random() < invalidRate) {
    await write(INVALID_LINES[Math.floor(random() * INVALID_LINES.length)] + '\n');
    continue;
  }
  const a = players[Math.floor(random() * playerCount)];
  let b = a;
  while (b === a) b = players[Math.floor(random() * playerCount)];
  const pA = 1 / (1 + 10 ** ((b.level - a.level) / 400));
  const r = random();
  const score = r < 0.08 ? '0.5' : r < 0.08 + 0.92 * pA ? '1' : '0';
  await write(`${a.name},${b.name},${score},${new Date(start + i * step).toISOString()}\n`);
}
stream.end();
await once(stream, 'finish');
console.log(`${lines} lignes écrites dans ${out} (${playerCount} joueurs).`);
