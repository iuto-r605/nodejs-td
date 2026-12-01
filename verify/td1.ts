import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, T, msg, load, tempDir, activeTimeouts, flush, rejects, rethrowTodoText } from './helpers.ts';

const elo = () => load(() => import('../src/elo.ts'), 'src/elo.ts', ['expectedScore', 'computeElo']);
const asyncUtils = () => load(() => import('../src/async-utils.ts'), 'src/async-utils.ts', ['wait', 'withTimeout', 'TimeoutError']);
const replayMod = () => load(() => import('../src/replay.ts'), 'src/replay.ts', ['loadMatches', 'replay', 'InvalidMatchFileError']);

const dir = tempDir();
function writeJson(name: string, data: unknown): string {
  const path = join(dir, name);
  writeFileSync(path, typeof data === 'string' ? data : JSON.stringify(data));
  return path;
}

const SAMPLE = [
  { playerA: 'alice', playerB: 'bob', scoreA: 1 },
  { playerA: 'alice', playerB: 'carol', scoreA: 1 },
  { playerA: 'dave', playerB: 'eve', scoreA: 0.5 },
  { playerA: 'bob', playerB: 'carol', scoreA: 0 },
];

function cleanEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  return env;
}

describe('TD1 — Fondamentaux & async', () => {
  it('expectedScore() calcule le score attendu', T, async () => {
    const { expectedScore } = await elo();
    const close = (a: number, b: number) => Math.abs(a - b) < 1e-6;
    assert.ok(
      close(expectedScore(1200, 1200), 0.5),
      msg('expectedScore(1200, 1200) = 0.5.', 'formule : 1 / (1 + 10^((rB − rA) / 400)).'),
    );
    const e = expectedScore(1400, 1200);
    assert.ok(
      close(e, 1 / (1 + 10 ** (-200 / 400))),
      msg(`expectedScore(1400, 1200) ≈ 0.7597, reçu ${e}.`, 'attention à l’ordre (rB − rA) dans l’exposant.'),
    );
    assert.ok(
      close(expectedScore(1400, 1200) + expectedScore(1200, 1400), 1),
      msg('expectedScore(a, b) + expectedScore(b, a) = 1.', 'les deux scores attendus sont complémentaires.'),
    );
  });

  it('computeElo() renvoie les nouveaux Elo arrondis', T, async () => {
    const { computeElo } = await elo();
    const r = computeElo(1200, 1200, 1);
    assert.deepEqual(
      { a: r?.a, b: r?.b },
      { a: 1216, b: 1184 },
      msg('computeElo(1200, 1200, 1) = { a: 1216, b: 1184 } (K = 32).', 'nouvel Elo = Elo + K × (score − score attendu).'),
    );
    const d = computeElo(1300, 1300, 0.5);
    assert.deepEqual({ a: d.a, b: d.b }, { a: 1300, b: 1300 }, msg('un nul entre deux joueurs de même Elo ne change rien.', 'score − score attendu = 0.'));
    const k = computeElo(1200, 1200, 0, 16);
    assert.deepEqual({ a: k.a, b: k.b }, { a: 1192, b: 1208 }, msg('computeElo(1200, 1200, 0, 16) = { a: 1192, b: 1208 }.', 'le 4e paramètre est le facteur K (32 par défaut).'));
  });

  it('computeElo() : entiers et somme des Elo conservée (±1)', T, async () => {
    const { computeElo, expectedScore } = await elo();
    const cases: [number, number, 0 | 0.5 | 1][] = [
      [1400, 1200, 1],
      [1400, 1200, 0],
      [1013, 1587, 0.5],
      [1850, 1100, 1],
      [987, 1234, 1],
    ];
    for (const [ra, rb, s] of cases) {
      const { a, b } = computeElo(ra, rb, s);
      assert.ok(Number.isInteger(a) && Number.isInteger(b), msg(`des Elo entiers pour computeElo(${ra}, ${rb}, ${s}), reçu ${a} / ${b}.`, 'Math.round.'));
      assert.ok(Math.abs(a + b - (ra + rb)) <= 1, msg(`a + b = ${ra + rb} (±1) pour computeElo(${ra}, ${rb}, ${s}), reçu ${a + b}.`, 'ce que gagne A, B le perd.'));
      const exact = ra + 32 * (s - expectedScore(ra, rb));
      assert.ok(Math.abs(a - exact) <= 1, msg(`a ≈ ${exact.toFixed(2)} pour computeElo(${ra}, ${rb}, ${s}), reçu ${a}.`, 'vérifiez la formule et le facteur K.'));
    }
  });

  it('wait() attend la durée demandée (horloge simulée)', T, async () => {
    const { wait } = await asyncUtils();
    mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] });
    try {
      let done = false;
      const p = wait(1000).then(() => {
        done = true;
      });
      mock.timers.tick(999);
      await flush();
      assert.equal(done, false, msg('wait(1000) n’est pas résolue après 999 ms.', 'utilisez setTimeout.'));
      mock.timers.tick(1);
      await p;
      assert.equal(done, true, msg('wait(1000) est résolue après 1000 ms.', 'resolve() dans le callback de setTimeout.'));
    } finally {
      mock.timers.reset();
    }
  });

  it('wait() est annulable avec un AbortSignal', T, async () => {
    const { wait } = await asyncUtils();
    const before = activeTimeouts();
    const controller = new AbortController();
    const p = wait(60_000, controller.signal);
    controller.abort();
    await rejects(
      p,
      (err: unknown) => (err as Error)?.name === 'AbortError',
      msg('wait() rejette avec une erreur AbortError quand le signal est annulé.', 'signal.addEventListener("abort", …) et reject(signal.reason).'),
    );
    assert.ok(activeTimeouts() <= before, msg('le timer est supprimé après l’annulation.', 'clearTimeout dans le gestionnaire « abort ».'));
    const already = new AbortController();
    already.abort();
    await rejects(wait(10, already.signal), undefined, msg('wait() rejette tout de suite si le signal est déjà annulé.', 'testez signal.aborted au début.'));
  });

  it('withTimeout() rejette avec TimeoutError et nettoie son timer', T, async () => {
    const { withTimeout, TimeoutError } = await asyncUtils();
    mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] });
    try {
      const slow = withTimeout(new Promise<never>(() => {}), 500);
      mock.timers.tick(500);
      await rejects(
        slow,
        (err: unknown) => err instanceof TimeoutError && (err as Error).name === 'TimeoutError',
        msg('withTimeout(promesse lente, 500) rejette avec une instance de TimeoutError (name = "TimeoutError").', 'Promise.race entre la promesse et un timer.'),
      );
    } finally {
      mock.timers.reset();
    }
    const before = activeTimeouts();
    const v = await withTimeout(Promise.resolve(42), 60_000);
    assert.equal(v, 42, msg('withTimeout(Promise.resolve(42), …) renvoie 42.', 'renvoyez la valeur de la promesse d’origine.'));
    assert.ok(activeTimeouts() <= before, msg('le timer de withTimeout est supprimé dès que la promesse est terminée.', 'clearTimeout dans un finally.'));
  });

  it('loadMatches() lit un fichier JSON de matchs', T, async () => {
    const { loadMatches } = await replayMod();
    const path = writeJson('ok.json', SAMPLE);
    const matches = await loadMatches(path);
    assert.deepEqual(matches, SAMPLE, msg('loadMatches() renvoie le tableau de matchs du fichier.', 'readFile (fs/promises) + JSON.parse.'));
    await rejects(loadMatches(join(dir, 'absent.json')), undefined, msg('loadMatches() rejette si le fichier n’existe pas.', 'ne capturez pas l’erreur de readFile sans la relancer.'));
  });

  it('loadMatches() signale le premier match invalide (InvalidMatchFileError)', T, async () => {
    const { loadMatches, InvalidMatchFileError } = await replayMod();
    const bad = [SAMPLE[0], SAMPLE[1], { playerA: 'alice', playerB: 'bob', scoreA: 2 }, { playerA: '', playerB: 'bob', scoreA: 1 }];
    await rejects(
      loadMatches(writeJson('bad.json', bad)),
      (err: unknown) => err instanceof InvalidMatchFileError && (err as { index?: unknown }).index === 2,
      msg('une InvalidMatchFileError avec index = 2 (scoreA = 2 est invalide).', 'validez chaque match : noms non vides, scoreA ∈ {0, 0.5, 1}.'),
    );
    await rejects(
      loadMatches(writeJson('bad2.json', [SAMPLE[0], { playerA: 'alice', scoreA: 1 }])),
      (err: unknown) => err instanceof InvalidMatchFileError && (err as { index?: unknown }).index === 1,
      msg('une InvalidMatchFileError avec index = 1 (playerB manquant).', 'chaque champ obligatoire doit être vérifié.'),
    );
  });

  it('replay() rejoue les matchs et trie le classement', T, async () => {
    const { replay } = await replayMod();
    const board = replay(SAMPLE as never);
    assert.ok(Array.isArray(board) && board.length === 5, msg('un classement de 5 joueurs.', 'un joueur par nom rencontré.'));
    const names = board.map((e) => e.name);
    assert.equal(names[0], 'alice', msg(`alice en tête, reçu ${names.join(', ')}.`, 'tri par Elo décroissant.'));
    assert.deepEqual(board.map((e) => e.rank), [1, 2, 3, 4, 5], msg('des rangs 1, 2, 3, 4, 5.', 'le rang commence à 1.'));
    assert.ok(board.every((e) => e.id === e.name), msg('id = nom du joueur.', 'il n’y a pas encore de base de données.'));
    const alice = board[0].elo;
    assert.ok(alice >= 1229 && alice <= 1233, msg(`alice ≈ 1231, reçu ${alice}.`, 'chaque match part des Elo mis à jour par les matchs précédents.'));
    const dave = board.findIndex((e) => e.name === 'dave');
    const eve = board.findIndex((e) => e.name === 'eve');
    assert.ok(dave >= 0 && dave < eve, msg('à Elo égal, tri par nom croissant (dave avant eve).', 'second critère de tri.'));
    const custom = replay([{ playerA: 'x', playerB: 'y', scoreA: 1 }], 1000, 10);
    assert.deepEqual(
      custom.map((e) => e.elo),
      [1005, 995],
      msg('replay(matches, 1000, 10) utilise Elo initial 1000 et K = 10.', 'transmettez initialElo et k.'),
    );
  });

  it('CLI elo-replay : affiche le classement (--top N)', T, async () => {
    const { replay } = await replayMod();
    const path = writeJson('cli.json', SAMPLE);
    const r = spawnSync(process.execPath, ['src/cli/elo-replay.ts', path, '--top', '3'], { cwd: ROOT, encoding: 'utf8', env: cleanEnv(), timeout: 8000 });
    rethrowTodoText(r.stderr);
    assert.equal(r.status, 0, msg(`code de sortie 0, reçu ${r.status} (stderr : ${(r.stderr || '').split('\n')[0]}).`, 'node src/cli/elo-replay.ts fichier.json --top 3'));
    const lines = r.stdout.trim().split(/\r?\n/).filter(Boolean);
    const expected = replay(SAMPLE as never).slice(0, 3).map((e) => `${e.rank}. ${e.name} ${e.elo}`);
    assert.deepEqual(lines, expected, msg(`les lignes ${JSON.stringify(expected)}.`, 'format « 1. alice 1231 », une ligne par joueur, limitée par --top.'));
  });

  it('CLI elo-replay : code 1 et message sur stderr si le fichier est invalide', T, async () => {
    const run = (file: string) => spawnSync(process.execPath, ['src/cli/elo-replay.ts', file], { cwd: ROOT, encoding: 'utf8', env: cleanEnv(), timeout: 8000 });
    for (const file of [join(dir, 'nope.json'), writeJson('cli-bad.json', [{ playerA: 'a', playerB: 'b', scoreA: 3 }])]) {
      const r = run(file);
      rethrowTodoText(r.stderr);
      assert.equal(r.status, 1, msg(`code de sortie 1 pour un fichier absent ou invalide, reçu ${r.status}.`, 'process.exitCode = 1 (ou process.exit(1)) dans le catch.'));
      assert.ok(r.stderr.trim().length > 0, msg('un message d’erreur sur stderr.', 'console.error(…).'));
      assert.ok(!/^\s+at /m.test(r.stderr), msg('un message lisible, sans stack trace.', 'affichez err.message, pas l’erreur brute.'));
    }
  });
});
