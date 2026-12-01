import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { checkRepositoryContract } from './contracts.ts';
import { ROOT, T, msg, load, tempDir, withApp, expectStatus, expectError, bodyJson, rejects } from './helpers.ts';

const database = () => load(() => import('../src/db/database.ts'), 'src/db/database.ts', ['openDatabase', 'migrate']);
const sqliteRepo = () =>
  load(() => import('../src/repositories/sqlite-player-repository.ts'), 'src/repositories/sqlite-player-repository.ts', ['SqlitePlayerRepository']);
const matchRepo = () => load(() => import('../src/repositories/match-repository.ts'), 'src/repositories/match-repository.ts', ['SqliteMatchRepository']);

const dir = tempDir();
let counter = 0;

/** Base de test migrée (fichier temporaire ou mémoire). */
async function freshDb(inFile = false): Promise<DatabaseSync> {
  const { openDatabase, migrate } = await database();
  const db = openDatabase(inFile ? join(dir, `td3-${++counter}.db`) : ':memory:');
  migrate(db);
  return db;
}

function tableNames(db: DatabaseSync): string[] {
  return (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((r) => r.name);
}

function countMatches(db: DatabaseSync): number {
  return Number((db.prepare('SELECT COUNT(*) AS n FROM matches').get() as { n: number }).n);
}

async function twoPlayers(db: DatabaseSync) {
  const { SqlitePlayerRepository } = await sqliteRepo();
  const repo = new SqlitePlayerRepository(db);
  const a = await repo.create('alice');
  const b = await repo.create('bob');
  return { repo, a, b };
}

const ATOMIC_HINT = 'une transaction : db.exec("BEGIN") … COMMIT, et ROLLBACK dans le catch (sans await entre les deux).';

describe('TD3 — Persistance & tests', () => {
  it('openDatabase() active les clés étrangères', T, async () => {
    const { openDatabase } = await database();
    const db = openDatabase(':memory:');
    try {
      const row = db.prepare('PRAGMA foreign_keys').get() as { foreign_keys: number } | undefined;
      assert.equal(Number(row?.foreign_keys), 1, msg('PRAGMA foreign_keys vaut 1.', 'db.exec("PRAGMA foreign_keys = ON") juste après l’ouverture.'));
    } finally {
      db.close();
    }
  });

  it('migrate() crée le schéma et ne rejoue pas les migrations', T, async () => {
    const { openDatabase, migrate } = await database();
    const db = openDatabase(':memory:');
    try {
      const first = migrate(db);
      assert.ok(
        Array.isArray(first) && first.length >= 1 && String(first[0]).startsWith('001'),
        msg(`le premier appel renvoie les versions appliquées (["001_init", …]), reçu ${JSON.stringify(first)}.`, 'lisez le dossier migrations/ (readdirSync), triez, appliquez.'),
      );
      const tables = tableNames(db);
      for (const t of ['players', 'matches', 'schema_migrations']) {
        assert.ok(tables.includes(t), msg(`la table ${t} existe après migrate(), tables trouvées : ${tables.join(', ') || 'aucune'}.`, 'complétez migrations/001_init.sql.'));
      }
      const second = migrate(db);
      assert.deepEqual(second, [], msg('le second appel renvoie [] (rien à appliquer).', 'enregistrez chaque version dans schema_migrations et ignorez celles déjà présentes.'));
      const n = Number((db.prepare('SELECT COUNT(*) AS n FROM schema_migrations').get() as { n: number }).n);
      assert.equal(n, first.length, msg('une ligne par migration dans schema_migrations.', 'INSERT INTO schema_migrations après chaque fichier.'));
    } finally {
      db.close();
    }
  });

  it('players.name est unique en base', T, async () => {
    const db = await freshDb();
    try {
      db.prepare("INSERT INTO players (id, name, elo, created_at) VALUES ('x1', 'zed', 1200, '2026-01-01')").run();
      assert.throws(
        () => db.prepare("INSERT INTO players (id, name, elo, created_at) VALUES ('x2', 'zed', 1200, '2026-01-01')").run(),
        msg('une contrainte UNIQUE sur players.name.', 'name TEXT NOT NULL UNIQUE.'),
      );
    } finally {
      db.close();
    }
  });

  it('SqlitePlayerRepository respecte le contrat PlayerRepository', T, async () => {
    const { SqlitePlayerRepository } = await sqliteRepo();
    const db = await freshDb();
    try {
      await checkRepositoryContract(new SqlitePlayerRepository(db), 'SqlitePlayerRepository');
    } finally {
      db.close();
    }
  });

  it('les données survivent à la réouverture de la base', T, async () => {
    const { openDatabase, migrate } = await database();
    const { SqlitePlayerRepository } = await sqliteRepo();
    const path = join(dir, 'persist.db');
    const db1 = openDatabase(path);
    migrate(db1);
    const created = await new SqlitePlayerRepository(db1).create('persistant', 1337);
    db1.close();
    const db2 = openDatabase(path);
    try {
      assert.deepEqual(migrate(db2), [], msg('aucune migration rejouée à la réouverture.', 'schema_migrations est persistée.'));
      const found = await new SqlitePlayerRepository(db2).findById(created.id);
      assert.deepEqual(found, created, msg('le joueur est retrouvé après fermeture et réouverture.', 'ouvrez bien le fichier passé en paramètre.'));
    } finally {
      db2.close();
    }
  });

  it('recordMatch() enregistre le match et met à jour les Elo', T, async () => {
    const { SqliteMatchRepository } = await matchRepo();
    const db = await freshDb();
    try {
      const { repo, a, b } = await twoPlayers(db);
      const matches = new SqliteMatchRepository(db);
      const m = await matches.recordMatch({ playerAId: a.id, playerBId: b.id, scoreA: 1, playedAt: '2026-10-01T10:00:00.000Z' });
      assert.ok(m && typeof m.id === 'string', msg('recordMatch() renvoie un MatchRecord avec un id.', 'crypto.randomUUID().'));
      assert.deepEqual(
        { ...m, id: 'x' },
        { id: 'x', playerAId: a.id, playerBId: b.id, scoreA: 1, playedAt: '2026-10-01T10:00:00.000Z', eloBeforeA: 1200, eloBeforeB: 1200, eloAfterA: 1216, eloAfterB: 1184 },
        msg('un MatchRecord complet (eloBefore/eloAfter des deux joueurs).', 'computeElo du TD1 sur les Elo lus en base.'),
      );
      assert.equal((await repo.findById(a.id))?.elo, 1216, msg('alice passe à 1216 en base.', 'UPDATE players SET elo = ? WHERE id = ?.'));
      assert.equal((await repo.findById(b.id))?.elo, 1184, msg('bob passe à 1184 en base.', 'mettez à jour les deux joueurs.'));
      assert.equal(countMatches(db), 1, msg('une ligne dans la table matches.', 'INSERT INTO matches.'));
      const { NotFoundError, ValidationError } = await import('../src/errors.ts');
      await rejects(matches.recordMatch({ playerAId: a.id, playerBId: 'inconnu', scoreA: 0 }), (e) => e instanceof NotFoundError, msg('joueur inconnu → NotFoundError.', 'vérifiez le résultat des SELECT.'));
      await rejects(matches.recordMatch({ playerAId: a.id, playerBId: a.id, scoreA: 0 }), (e) => e instanceof ValidationError, msg('playerAId = playerBId → ValidationError.', 'un joueur ne joue pas contre lui-même.'));
    } finally {
      db.close();
    }
  });

  it('recordMatch() est atomique (échec sur le joueur B)', T, async () => {
    const { SqliteMatchRepository } = await matchRepo();
    const db = await freshDb();
    try {
      const { repo, a, b } = await twoPlayers(db);
      db.exec(`CREATE TRIGGER verify_fail_b BEFORE UPDATE ON players WHEN NEW.id = '${b.id}' BEGIN SELECT RAISE(ABORT, 'échec simulé'); END;`);
      const matches = new SqliteMatchRepository(db);
      await rejects(matches.recordMatch({ playerAId: a.id, playerBId: b.id, scoreA: 1 }), undefined, msg('recordMatch() rejette si la mise à jour de B échoue.', 'ne capturez pas l’erreur sans la relancer.'));
      assert.equal((await repo.findById(a.id))?.elo, 1200, msg('si la mise à jour du 2e joueur échoue, l’Elo du 1er ne doit pas avoir changé.', ATOMIC_HINT));
      assert.equal(countMatches(db), 0, msg('aucun match enregistré si la transaction échoue.', ATOMIC_HINT));
    } finally {
      db.close();
    }
  });

  it('recordMatch() annule proprement (échec sur A, puis nouvel essai)', T, async () => {
    const { SqliteMatchRepository } = await matchRepo();
    const db = await freshDb();
    try {
      const { repo, a, b } = await twoPlayers(db);
      db.exec(`CREATE TRIGGER verify_fail_a BEFORE UPDATE ON players WHEN NEW.id = '${a.id}' BEGIN SELECT RAISE(ABORT, 'échec simulé'); END;`);
      const matches = new SqliteMatchRepository(db);
      await rejects(matches.recordMatch({ playerAId: a.id, playerBId: b.id, scoreA: 0 }), undefined, msg('recordMatch() rejette si la mise à jour de A échoue.', 'propagez l’erreur.'));
      assert.equal((await repo.findById(b.id))?.elo, 1200, msg('si la mise à jour d’un joueur échoue, l’autre ne doit pas avoir changé.', ATOMIC_HINT));
      assert.equal(countMatches(db), 0, msg('aucun match enregistré.', ATOMIC_HINT));
      db.exec('DROP TRIGGER verify_fail_a');
      const ok = await matches.recordMatch({ playerAId: a.id, playerBId: b.id, scoreA: 0 });
      assert.equal(ok.eloAfterB, 1216, msg('après un échec, un nouvel enregistrement fonctionne (la transaction a bien été terminée).', 'ROLLBACK dans le catch, sinon le BEGIN suivant échoue.'));
    } finally {
      db.close();
    }
  });

  it('listByPlayer() renvoie les matchs du plus récent au plus ancien', T, async () => {
    const { SqliteMatchRepository } = await matchRepo();
    const { SqlitePlayerRepository } = await sqliteRepo();
    const db = await freshDb();
    try {
      const { a, b } = await twoPlayers(db);
      const c = await new SqlitePlayerRepository(db).create('carol');
      const matches = new SqliteMatchRepository(db);
      await matches.recordMatch({ playerAId: a.id, playerBId: b.id, scoreA: 1, playedAt: '2026-10-01T10:00:00.000Z' });
      await matches.recordMatch({ playerAId: c.id, playerBId: a.id, scoreA: 0.5, playedAt: '2026-10-03T10:00:00.000Z' });
      await matches.recordMatch({ playerAId: b.id, playerBId: c.id, scoreA: 0, playedAt: '2026-10-02T10:00:00.000Z' });
      const list = await matches.listByPlayer(a.id);
      assert.deepEqual(
        list.map((m) => m.playedAt),
        ['2026-10-03T10:00:00.000Z', '2026-10-01T10:00:00.000Z'],
        msg('les 2 matchs d’alice (en A ou en B), le plus récent d’abord.', 'WHERE player_a_id = ? OR player_b_id = ? ORDER BY played_at DESC.'),
      );
      assert.equal(list[0].scoreA, 0.5, msg('scoreA relu = 0.5.', 'conversion des colonnes snake_case vers le MatchRecord.'));
      assert.deepEqual(await matches.listByPlayer('inconnu'), [], msg('[] pour un joueur sans match.', 'tableau vide.'));
    } finally {
      db.close();
    }
  });

  it('buildApp({ db }) utilise la base fournie', T, async () => {
    const db = await freshDb(true);
    try {
      await withApp({ db }, async (app) => {
        const res = await app.inject({ method: 'POST', url: '/players', payload: { name: 'stocke' } });
        expectStatus(res, 201, 'POST /players', 'route du TD2.');
      });
      const { SqlitePlayerRepository } = await sqliteRepo();
      const found = await new SqlitePlayerRepository(db).findByName('stocke');
      assert.ok(found, msg('le joueur créé via l’API est dans la base passée à buildApp({ db }).', 'buildApp doit utiliser SqlitePlayerRepository(options.db) ; « :memory: » seulement si db est absent.'));
    } finally {
      db.close();
    }
  });

  it('POST /matches et GET /players/:id/matches', T, async () => {
    await withApp(undefined, async (app) => {
      const create = async (name: string) => {
        const r = await app.inject({ method: 'POST', url: '/players', payload: { name } });
        expectStatus(r, 201, `POST /players ${name}`, 'création du joueur.');
        return bodyJson<{ id: string }>(r, 'POST /players');
      };
      const a = await create('neo');
      const b = await create('smith');
      const res = await app.inject({ method: 'POST', url: '/matches', payload: { playerAId: a.id, playerBId: b.id, scoreA: 1 } });
      expectStatus(res, 201, 'POST /matches', 'route POST /matches qui appelle recordMatch.');
      const body = bodyJson<{ match?: { eloAfterA?: number }; playerA?: { elo?: number }; playerB?: { elo?: number } }>(res, 'POST /matches');
      assert.ok(
        body.match?.eloAfterA === 1216 && body.playerA?.elo === 1216 && body.playerB?.elo === 1184,
        msg(`{ match: MatchRecord, playerA: Player, playerB: Player } avec les Elo à jour, reçu ${res.body.slice(0, 200)}.`, 'relisez les deux joueurs après recordMatch.'),
      );
      const unknown = await app.inject({ method: 'POST', url: '/matches', payload: { playerAId: a.id, playerBId: '00000000-0000-0000-0000-000000000000', scoreA: 1 } });
      expectError(unknown, 404, 'NOT_FOUND', 'POST /matches avec un joueur inconnu', 'NotFoundError.');
      const same = await app.inject({ method: 'POST', url: '/matches', payload: { playerAId: a.id, playerBId: a.id, scoreA: 1 } });
      expectError(same, 400, 'VALIDATION', 'POST /matches avec playerAId = playerBId', 'ValidationError.');
      const badScore = await app.inject({ method: 'POST', url: '/matches', payload: { playerAId: a.id, playerBId: b.id, scoreA: 2 } });
      expectError(badScore, 400, 'VALIDATION', 'POST /matches avec scoreA = 2', 'schéma : scoreA ∈ {0, 0.5, 1}.');
      const list = await app.inject({ method: 'GET', url: `/players/${a.id}/matches` });
      expectStatus(list, 200, 'GET /players/:id/matches', 'route qui appelle listByPlayer.');
      const items = bodyJson<unknown[]>(list, 'GET /players/:id/matches');
      assert.ok(Array.isArray(items) && items.length === 1, msg('un tableau contenant le match joué.', 'renvoyez directement le tableau de MatchRecord.'));
      const nf = await app.inject({ method: 'GET', url: '/players/00000000-0000-0000-0000-000000000000/matches' });
      expectError(nf, 404, 'NOT_FOUND', 'GET /players/<id inconnu>/matches', 'vérifiez que le joueur existe.');
    });
  });

  it('au moins 5 tests écrits dans test/, et ils passent', { timeout: 15_000 }, async () => {
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    const r = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', '--test', '--test-reporter=tap', 'test/**/*.test.ts'], {
      cwd: ROOT,
      encoding: 'utf8',
      env,
      timeout: 14_000,
    });
    const pass = Number(/^# pass (\d+)/m.exec(r.stdout)?.[1] ?? 0);
    const fail = Number(/^# fail (\d+)/m.exec(r.stdout)?.[1] ?? 0);
    assert.equal(fail, 0, msg(`tous vos tests passent (pnpm test), ${fail} en échec.`, 'lancez pnpm test pour voir le détail.'));
    assert.ok(pass >= 5, msg(`au moins 5 tests dans test/*.test.ts, trouvés : ${pass}.`, 'testez computeElo, le repository SQLite (base « :memory: ») et l’API (app.inject).'));
  });
});
