import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { DatabaseSync } from 'node:sqlite';
import { T, msg, load, tempDir, withApp, expectStatus, deadline, rejects } from './helpers.ts';

const parser = () => load(() => import('../src/csv/parse-matches.ts'), 'src/csv/parse-matches.ts', ['createMatchCsvParser']);
const importer = () => load(() => import('../src/csv/import-matches.ts'), 'src/csv/import-matches.ts', ['importMatchesCsv']);
const exporter = () => load(() => import('../src/csv/export-leaderboard.ts'), 'src/csv/export-leaderboard.ts', ['leaderboardCsvStream']);
const pairing = () => load(() => import('../src/workers/pairing.ts'), 'src/workers/pairing.ts', ['pairClosest']);
const inWorker = () => load(() => import('../src/workers/run-in-worker.ts'), 'src/workers/run-in-worker.ts', ['pairClosestInWorker']);
const database = () => load(() => import('../src/db/database.ts'), 'src/db/database.ts', ['openDatabase', 'migrate']);

const dir = tempDir();
let counter = 0;
const HEADER = 'playerA,playerB,scoreA,playedAt';

async function freshDb(inFile = false): Promise<DatabaseSync> {
  const { openDatabase, migrate } = await database();
  const db = openDatabase(inFile ? join(dir, `td5-${++counter}.db`) : ':memory:');
  migrate(db);
  return db;
}

/** Pousse `chunks` dans le parseur et collecte les objets et les lignes invalides. */
async function parse(chunks: (string | Buffer)[]) {
  const { createMatchCsvParser } = await parser();
  const p = createMatchCsvParser();
  assert.ok(p instanceof Transform, msg('createMatchCsvParser() renvoie un stream Transform.', 'new Transform({ readableObjectMode: true, transform, flush }).'));
  const items: unknown[] = [];
  const invalid: unknown[] = [];
  p.on('invalid', (i: unknown) => invalid.push(i));
  await deadline(
    pipeline(
      Readable.from(chunks, { objectMode: false }),
      p,
      async function (source: AsyncIterable<unknown>) {
        for await (const item of source) items.push(item);
      },
    ),
    5000,
    msg('le pipeline se termine.', 'appelez le callback de transform() et de flush().'),
  );
  return { items, invalid };
}

/** Petit générateur pseudo-aléatoire reproductible. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeMatches(n: number, players: number, seed: number) {
  const r = rng(seed);
  const names = Array.from({ length: players }, (_, i) => `p${i}`);
  const out: { playerA: string; playerB: string; scoreA: 0 | 0.5 | 1; playedAt: string }[] = [];
  for (let i = 0; i < n; i++) {
    const a = names[Math.floor(r() * players)];
    let b = a;
    while (b === a) b = names[Math.floor(r() * players)];
    const x = r();
    out.push({ playerA: a, playerB: b, scoreA: x < 0.1 ? 0.5 : x < 0.55 ? 1 : 0, playedAt: new Date(Date.UTC(2025, 0, 1) + i * 60_000).toISOString() });
  }
  return out;
}

function writeCsv(name: string, rows: string[]): string {
  const path = join(dir, name);
  writeFileSync(path, [HEADER, ...rows].join('\n') + '\n');
  return path;
}

async function readAll(stream: Readable): Promise<string> {
  let text = '';
  for await (const chunk of stream) text += typeof chunk === 'string' ? chunk : Buffer.from(chunk as Uint8Array).toString('utf8');
  return text;
}

describe('TD5 — Streams & workers', () => {
  it('parseur CSV : lignes valides, y compris coupées entre deux chunks', T, async () => {
    const { items } = await parse([
      'playerA,playerB,sco',
      'reA,playedAt\nalice,bo',
      'b,1,2025-01-01T10:00:00.000Z\r\nbob,carol,0.5,2025-01-0',
      '2T10:00:00.000Z\n',
      Buffer.from('carol,alice,0,2025-01-03T10:00:00.000Z'),
    ]);
    assert.deepEqual(
      items,
      [
        { playerA: 'alice', playerB: 'bob', scoreA: 1, playedAt: '2025-01-01T10:00:00.000Z' },
        { playerA: 'bob', playerB: 'carol', scoreA: 0.5, playedAt: '2025-01-02T10:00:00.000Z' },
        { playerA: 'carol', playerB: 'alice', scoreA: 0, playedAt: '2025-01-03T10:00:00.000Z' },
      ],
      msg('3 objets MatchInput (scoreA numérique), y compris la dernière ligne sans \\n final.', 'gardez le morceau de ligne incomplet dans un tampon ; traitez le reste dans flush().'),
    );
  });

  it('parseur CSV : lignes invalides signalées (événement « invalid ») et ignorées', T, async () => {
    const { items, invalid } = await parse([
      [HEADER, 'alice,bob,1,2025-01-01T10:00:00.000Z', 'alice,bob,2,2025-01-01T10:00:00.000Z', 'ligne,cassée', '', 'eve,eve,1,2025-01-01T10:00:00.000Z', ',bob,1,2025-01-01T10:00:00.000Z', 'dave,eve,0.5,'].join('\n'),
    ]);
    assert.equal(items.length, 2, msg(`2 lignes valides (la première et la dernière, playedAt vide autorisé), reçu ${items.length}.`, 'validez chaque champ ; une ligne vide n’est ni valide ni invalide.'));
    const lines = invalid.map((i) => (i as { line?: number }).line);
    assert.deepEqual(lines, [3, 4, 6, 7], msg(`événements invalid pour les lignes 3, 4, 6 et 7 (l’en-tête est la ligne 1), reçu ${JSON.stringify(lines)}.`, 'comptez toutes les lignes, y compris l’en-tête et les lignes vides.'));
    assert.ok(invalid.every((i) => typeof (i as { reason?: unknown }).reason === 'string'), msg('chaque événement invalid contient une raison (reason).', '{ line, reason }.'));
  });

  it('importMatchesCsv() : compteurs imported / invalid / players', T, async () => {
    const { importMatchesCsv } = await importer();
    const db = await freshDb();
    try {
      const path = writeCsv('small.csv', ['alice,bob,1,2025-01-01T10:00:00.000Z', 'pas,valide', 'bob,carol,0,2025-01-02T10:00:00.000Z', 'carol,alice,0.5,2025-01-03T10:00:00.000Z']);
      const res = await importMatchesCsv(path, db, { batchSize: 2 });
      assert.deepEqual(res, { imported: 3, invalid: 1, players: 3 }, msg(`{ imported: 3, invalid: 1, players: 3 }, reçu ${JSON.stringify(res)}.`, 'comptez les matchs insérés, les événements invalid et les joueurs créés.'));
      const n = Number((db.prepare('SELECT COUNT(*) AS n FROM matches').get() as { n: number }).n);
      assert.equal(n, 3, msg('3 lignes dans la table matches (lot incomplet final compris).', 'insérez le dernier lot à la fin du stream (final / flush).'));
    } finally {
      db.close();
    }
  });

  it('importMatchesCsv() : même classement final que replay() du TD1', { timeout: 15_000 }, async () => {
    const { importMatchesCsv } = await importer();
    const { replay } = await import('../src/replay.ts');
    const matches = makeMatches(3000, 40, 7);
    const path = writeCsv('replay.csv', matches.map((m) => `${m.playerA},${m.playerB},${m.scoreA},${m.playedAt}`));
    const db = await freshDb();
    try {
      await importMatchesCsv(path, db, { batchSize: 250 });
      const expected = replay(matches).map((e) => [e.name, e.elo]);
      const actual = (db.prepare('SELECT name, elo FROM players ORDER BY elo DESC, name ASC').all() as { name: string; elo: number }[]).map((r) => [r.name, Number(r.elo)]);
      assert.deepEqual(actual, expected, msg('les Elo en base après import sont exactement ceux de replay() sur les mêmes matchs.', 'gardez les Elo courants en mémoire (Map) et appliquez computeElo dans l’ordre du fichier.'));
    } finally {
      db.close();
    }
  });

  it('importMatchesCsv() : insertion par lots en transaction (20 000 lignes, base fichier)', { timeout: 15_000 }, async () => {
    const { importMatchesCsv } = await importer();
    const matches = makeMatches(20_000, 200, 3);
    const path = writeCsv('big.csv', matches.map((m) => `${m.playerA},${m.playerB},${m.scoreA},${m.playedAt}`));
    const db = await freshDb(true);
    try {
      const res = await deadline(
        importMatchesCsv(path, db),
        10_000,
        msg('20 000 lignes importées en moins de 10 s dans une base fichier.', 'sans transaction, chaque INSERT est écrit sur le disque un par un : regroupez-les (BEGIN … COMMIT par lot de batchSize).'),
      );
      assert.equal(res.imported, 20_000, msg('imported = 20 000.', 'comptez chaque match inséré.'));
    } finally {
      try {
        db.close();
      } catch {
        /* import encore en cours */
      }
    }
  });

  it('leaderboardCsvStream() : CSV rank,name,elo trié', T, async () => {
    const { leaderboardCsvStream } = await exporter();
    const db = await freshDb();
    try {
      const insert = db.prepare("INSERT INTO players (id, name, elo, created_at) VALUES (?, ?, ?, '2025-01-01')");
      insert.run('1', 'bob', 1300);
      insert.run('2', 'alice', 1300);
      insert.run('3', 'carol', 1500);
      const stream = leaderboardCsvStream(db);
      assert.ok(stream instanceof Readable, msg('leaderboardCsvStream() renvoie un Readable.', 'Readable.from(générateur).'));
      const lines = (await readAll(stream)).trim().split(/\r?\n/);
      assert.deepEqual(lines, ['rank,name,elo', '1,carol,1500', '2,alice,1300', '3,bob,1300'], msg('l’en-tête puis une ligne par joueur, Elo décroissant puis nom croissant.', 'ORDER BY elo DESC, name ASC.'));
    } finally {
      db.close();
    }
  });

  it('GET /leaderboard.csv renvoie du text/csv', T, async () => {
    await withApp(undefined, async (app) => {
      for (const name of ['zed', 'amy']) {
        const r = await app.inject({ method: 'POST', url: '/players', payload: { name } });
        expectStatus(r, 201, `POST /players ${name}`, 'route du TD2.');
      }
      const res = await app.inject({ method: 'GET', url: '/leaderboard.csv' });
      expectStatus(res, 200, 'GET /leaderboard.csv', 'route qui envoie leaderboardCsvStream(db) avec reply.send(stream).');
      assert.match(String(res.headers['content-type']), /text\/csv/, msg('content-type: text/csv.', 'reply.type("text/csv; charset=utf-8").'));
      assert.deepEqual(res.body.trim().split(/\r?\n/), ['rank,name,elo', '1,amy,1200', '2,zed,1200'], msg('le classement complet au format CSV.', 'réutilisez leaderboardCsvStream.'));
    });
  });

  it('pairClosest() : appariement glouton par Elo le plus proche', T, async () => {
    const { pairClosest } = await pairing();
    const pairs = pairClosest([
      { id: 'a', elo: 1000 },
      { id: 'b', elo: 1300 },
      { id: 'c', elo: 1010 },
      { id: 'd', elo: 1290 },
      { id: 'e', elo: 2000 },
    ]);
    assert.deepEqual(pairs, [['a', 'c'], ['b', 'd']], msg('[["a","c"],["b","d"]] (e reste seul).', 'le plus ancien non apparié choisit le plus proche en Elo parmi les non appariés.'));
    const tie = pairClosest([
      { id: 'x', elo: 1500 },
      { id: 'y', elo: 1550 },
      { id: 'z', elo: 1450 },
    ]);
    assert.deepEqual(tie, [['x', 'y']], msg('en cas d’égalité de distance, le premier dans le tableau : [["x","y"]].', 'comparez avec < (strict) pour garder le premier.'));
    assert.deepEqual(pairClosest([]), [], msg('[] pour une file vide.', 'cas limite.'));
  });

  it('pairClosestInWorker() : même résultat, calculé dans un worker', T, async () => {
    const { pairClosest } = await pairing();
    const { pairClosestInWorker } = await inWorker();
    const r = rng(11);
    const players = Array.from({ length: 501 }, (_, i) => ({ id: `p${i}`, elo: Math.round(800 + r() * 1400) }));
    const result = await deadline(pairClosestInWorker(players), 8000, msg('pairClosestInWorker() se termine.', 'le worker doit renvoyer son résultat avec parentPort.postMessage.'));
    assert.deepEqual(result, pairClosest(players), msg('le même résultat que pairClosest().', 'le worker appelle pairClosest sur workerData.'));
  });

  it('pairClosestInWorker() ne bloque pas la boucle d’événements (15 000 joueurs)', { timeout: 15_000 }, async () => {
    const { pairClosestInWorker } = await inWorker();
    const r = rng(5);
    const players = Array.from({ length: 15_000 }, (_, i) => ({ id: `p${i}`, elo: Math.round(800 + r() * 1400) }));
    let ticks = 0;
    let last = performance.now();
    let maxGap = 0;
    const interval = setInterval(() => {
      const now = performance.now();
      maxGap = Math.max(maxGap, now - last);
      last = now;
      ticks++;
    }, 10);
    try {
      const started = performance.now();
      const pairs = await deadline(pairClosestInWorker(players), 13_000, msg('pairClosestInWorker() se termine.', 'résolvez la promesse sur l’événement message du worker.'));
      const duration = performance.now() - started;
      assert.equal(pairs.length, 7500, msg('7 500 paires.', 'tous les joueurs sont appariés (nombre pair).'));
      assert.ok(
        maxGap < 250 && ticks >= Math.min(5, duration / 50),
        msg(`un setInterval(…, 10) continue de tourner pendant le calcul (plus long blocage observé : ${Math.round(maxGap)} ms).`, 'le calcul O(n²) doit se faire dans le worker, pas dans le thread principal.'),
      );
    } finally {
      clearInterval(interval);
    }
  });

  it('pairClosestInWorker() rejette si le worker plante', T, async () => {
    const { pairClosestInWorker } = await inWorker();
    await rejects(
      deadline(pairClosestInWorker(null as never), 8000, 'aucune réponse du worker'),
      (e) => e instanceof Error && e.message !== 'aucune réponse du worker',
      msg('la promesse est rejetée quand le code du worker lève une exception.', 'worker.on("error", reject) (et « exit » avec un code ≠ 0).'),
    );
  });
});
