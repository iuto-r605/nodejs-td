import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { checkRepositoryContract } from './contracts.ts';
import { T, msg, load, withApp, expectStatus, expectError, bodyJson, rejects } from './helpers.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const vanilla = () => load(() => import('../src/http-vanilla.ts'), 'src/http-vanilla.ts', ['createVanillaServer']);
const memRepo = () =>
  load(() => import('../src/repositories/in-memory-player-repository.ts'), 'src/repositories/in-memory-player-repository.ts', [
    'InMemoryPlayerRepository',
  ]);
const service = () => load(() => import('../src/services/player-service.ts'), 'src/services/player-service.ts', ['PlayerService']);
const errors = () => load(() => import('../src/errors.ts'), 'src/errors.ts', ['NotFoundError', 'ConflictError', 'ValidationError']);

describe('TD2 — API HTTP', () => {
  it('node:http : GET /health et 404 JSON', T, async () => {
    const { createVanillaServer } = await vanilla();
    const server = createVanillaServer();
    assert.ok(server && typeof server.listen === 'function', msg('createVanillaServer() renvoie un http.Server.', 'http.createServer(…).'));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const res = await fetch(`${base}/health`);
      assert.equal(res.status, 200, msg(`GET /health → 200, reçu ${res.status}.`, 'testez req.method et req.url.'));
      assert.match(res.headers.get('content-type') ?? '', /application\/json/, msg('en-tête content-type: application/json.', 'res.writeHead(200, { "content-type": … }).'));
      assert.deepEqual(await res.json(), { status: 'ok' }, msg('corps {"status":"ok"}.', 'JSON.stringify.'));
      const nf = await fetch(`${base}/nimporte-quoi`);
      assert.equal(nf.status, 404, msg(`une route inconnue → 404, reçu ${nf.status}.`, 'cas par défaut.'));
      assert.match(nf.headers.get('content-type') ?? '', /application\/json/, msg('la réponse 404 est aussi du JSON.', 'même en-tête content-type.'));
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('InMemoryPlayerRepository respecte le contrat PlayerRepository', T, async () => {
    const { InMemoryPlayerRepository } = await memRepo();
    await checkRepositoryContract(new InMemoryPlayerRepository(), 'InMemoryPlayerRepository');
  });

  it('PlayerService lève les erreurs métier (ValidationError, ConflictError, NotFoundError)', T, async () => {
    const { InMemoryPlayerRepository } = await memRepo();
    const { PlayerService } = await service();
    const { NotFoundError, ConflictError, ValidationError } = await errors();
    const svc = new PlayerService(new InMemoryPlayerRepository());
    const p = await svc.register('neo_42');
    assert.equal(p?.elo, 1200, msg('register("neo_42") crée un joueur à 1200.', 'déléguez au repository.'));
    for (const bad of ['a', 'x'.repeat(21), 'avec espace', 'é']) {
      await rejects(
        svc.register(bad),
        (e) => e instanceof ValidationError,
        msg(`register(${JSON.stringify(bad)}) lève ValidationError.`, '2 à 20 caractères parmi [a-zA-Z0-9_-].'),
      );
    }
    await rejects(svc.register('neo_42'), (e) => e instanceof ConflictError, msg('un nom déjà pris lève ConflictError.', 'repo.findByName avant de créer.'));
    await rejects(svc.getById('inconnu'), (e) => e instanceof NotFoundError, msg('getById(id inconnu) lève NotFoundError.', 'le repository renvoie null : à vous de lever l’erreur.'));
    assert.deepEqual(await svc.getById(p.id), p, msg('getById(id) renvoie le joueur.', 'repo.findById.'));
  });

  it('Fastify : GET /health', T, async () => {
    await withApp(undefined, async (app) => {
      const res = await app.inject({ method: 'GET', url: '/health' });
      expectStatus(res, 200, 'GET /health', 'déclarez la route dans buildApp (ou un plugin enregistré par buildApp).');
      assert.deepEqual(bodyJson(res, 'GET /health'), { status: 'ok' }, msg('corps {"status":"ok"}.', 'renvoyez simplement l’objet depuis le handler.'));
    });
  });

  it('POST /players crée un joueur (201)', T, async () => {
    await withApp(undefined, async (app) => {
      const res = await app.inject({ method: 'POST', url: '/players', payload: { name: 'trinity' } });
      expectStatus(res, 201, 'POST /players {"name":"trinity"}', 'reply.code(201).');
      const p = bodyJson<Record<string, unknown>>(res, 'POST /players');
      assert.ok(UUID.test(String(p.id)) && p.name === 'trinity' && p.elo === 1200, msg(`un Player { id, name: "trinity", elo: 1200 }, reçu ${res.body}.`, 'renvoyez le joueur créé.'));
      const keys = Object.keys(p).sort();
      assert.deepEqual(keys, ['elo', 'id', 'name'], msg(`exactement les champs id, name, elo, reçu ${keys.join(', ')}.`, 'schéma de réponse TypeBox.'));
    });
  });

  it('POST /players valide le corps (400 VALIDATION)', T, async () => {
    await withApp(undefined, async (app) => {
      for (const payload of [{}, { name: 'a' }, { name: 'nom avec espaces' }, { name: 'x'.repeat(21) }]) {
        const res = await app.inject({ method: 'POST', url: '/players', payload });
        expectError(res, 400, 'VALIDATION', `POST /players ${JSON.stringify(payload)}`, 'schéma TypeBox (minLength, maxLength, pattern) + setErrorHandler qui traduit error.validation.');
      }
    });
  });

  it('POST /players refuse un nom déjà pris (409 CONFLICT)', T, async () => {
    await withApp(undefined, async (app) => {
      const first = await app.inject({ method: 'POST', url: '/players', payload: { name: 'morpheus' } });
      expectStatus(first, 201, 'POST /players {"name":"morpheus"}', 'création du joueur.');
      const res = await app.inject({ method: 'POST', url: '/players', payload: { name: 'morpheus' } });
      expectError(res, 409, 'CONFLICT', 'POST /players avec un nom déjà pris', 'ConflictError dans le service, traduite par le setErrorHandler.');
    });
  });

  it('GET /players/:id → 200 ou 404 NOT_FOUND', T, async () => {
    await withApp(undefined, async (app) => {
      const created = await app.inject({ method: 'POST', url: '/players', payload: { name: 'smith' } });
      expectStatus(created, 201, 'POST /players', 'création du joueur.');
      const p = bodyJson<{ id: string }>(created, 'POST /players');
      const res = await app.inject({ method: 'GET', url: `/players/${p.id}` });
      expectStatus(res, 200, `GET /players/${p.id}`, 'paramètre de route :id.');
      assert.deepEqual(bodyJson(res, 'GET /players/:id'), bodyJson(created, 'POST /players'), msg('le même joueur que celui créé.', 'service.getById.'));
      const nf = await app.inject({ method: 'GET', url: '/players/00000000-0000-0000-0000-000000000000' });
      expectError(nf, 404, 'NOT_FOUND', 'GET /players/<id inconnu>', 'NotFoundError traduite par le setErrorHandler.');
      const route = await app.inject({ method: 'GET', url: '/route/inconnue' });
      expectError(route, 404, 'NOT_FOUND', 'GET /route/inconnue', 'app.setNotFoundHandler.');
    });
  });

  it('GET /leaderboard est paginé et validé', T, async () => {
    await withApp(undefined, async (app) => {
      const names = Array.from({ length: 25 }, (_, i) => `joueur${String(i + 1).padStart(2, '0')}`);
      for (const name of [...names].reverse()) {
        const r = await app.inject({ method: 'POST', url: '/players', payload: { name } });
        expectStatus(r, 201, `POST /players ${name}`, 'création des joueurs.');
      }
      const def = await app.inject({ method: 'GET', url: '/leaderboard' });
      expectStatus(def, 200, 'GET /leaderboard', 'route GET /leaderboard.');
      const d = bodyJson<{ items: unknown[]; page: number; pageSize: number; total: number }>(def, 'GET /leaderboard');
      assert.deepEqual(
        { n: d.items?.length, page: d.page, pageSize: d.pageSize, total: d.total },
        { n: 20, page: 1, pageSize: 20, total: 25 },
        msg('par défaut page = 1, pageSize = 20 → 20 joueurs, total = 25.', 'valeurs par défaut dans le schéma querystring.'),
      );
      const res = await app.inject({ method: 'GET', url: '/leaderboard?page=2&pageSize=10' });
      expectStatus(res, 200, 'GET /leaderboard?page=2&pageSize=10', 'querystring page et pageSize (entiers).');
      const body = bodyJson<{ items: { rank: number; name: string; elo: number; id: string }[] }>(res, 'GET /leaderboard');
      assert.deepEqual(
        body.items.map((e) => [e.rank, e.name]),
        names.slice(10, 20).map((n, i) => [11 + i, n]),
        msg('page 2 : joueur11 … joueur20, rangs 11 à 20 (même Elo → tri par nom).', 'tri Elo décroissant puis nom croissant ; rang global.'),
      );
      for (const url of ['/leaderboard?pageSize=101', '/leaderboard?page=0', '/leaderboard?page=abc']) {
        const bad = await app.inject({ method: 'GET', url });
        expectError(bad, 400, 'VALIDATION', `GET ${url}`, 'schéma querystring : page ≥ 1, 1 ≤ pageSize ≤ 100.');
      }
    });
  });
});
