import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import {
  ROOT,
  T,
  msg,
  load,
  tempDir,
  withApp,
  listen,
  expectStatus,
  expectError,
  bodyJson,
  rejects,
  connectWs,
  connectSse,
  deadline,
  rethrowTodoText,
} from './helpers.ts';

const password = () => load(() => import('../src/auth/password.ts'), 'src/auth/password.ts', ['hashPassword', 'verifyPassword']);
const jwt = () => load(() => import('../src/auth/jwt.ts'), 'src/auth/jwt.ts', ['signJwt', 'verifyJwt', 'InvalidTokenError']);
const config = () => load(() => import('../src/config.ts'), 'src/config.ts', ['loadConfig', 'ConfigError']);

const SECRET = 'une-cle-de-test-de-plus-de-32-caracteres';
const AUTH = { auth: { jwtSecret: SECRET } };
/** Jeton HS256 standard signé avec SECRET (expire en 2100). */
const KNOWN_TOKEN =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiI0MiIsIm5hbWUiOiJhbGljZSIsImlhdCI6MTcwMDAwMDAwMCwiZXhwIjo0MTAyNDQ0ODAwfQ.WwjoAozvYyeUkKPj159PRDjFNo63UNftjG2bulR6bm0';

const wsUrl = (base: string, path: string) => base.replace('http://', 'ws://') + path;

function decodePart(part: string): Record<string, unknown> {
  return JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as Record<string, unknown>;
}

async function register(app: FastifyInstance, name: string, pw = 'motdepasse-solide'): Promise<{ player: { id: string; name: string }; token: string }> {
  const res = await app.inject({ method: 'POST', url: '/auth/register', payload: { name, password: pw } });
  expectStatus(res, 201, `POST /auth/register ${name}`, 'route active quand buildApp reçoit { auth: { jwtSecret } }.');
  const body = bodyJson<{ player: { id: string; name: string }; token: string }>(res, 'POST /auth/register');
  assert.ok(body.player?.id && typeof body.token === 'string', msg(`{ player, token }, reçu ${res.body.slice(0, 200)}.`, 'renvoyez le joueur créé et un JWT signé.'));
  return body;
}

describe('TD6 — Sécurité & mise en prod', () => {
  it('hashPassword() : format scrypt$sel$hash et sel aléatoire', T, async () => {
    const { hashPassword } = await password();
    const h1 = await hashPassword('secret123');
    const h2 = await hashPassword('secret123');
    assert.match(String(h1), /^scrypt\$[0-9a-f]{16,}\$[0-9a-f]{32,}$/, msg(`le format « scrypt$<sel hex>$<hash hex> », reçu ${h1}.`, 'randomBytes(16).toString("hex") pour le sel.'));
    assert.notEqual(h1, h2, msg('deux hachages du même mot de passe sont différents.', 'un nouveau sel aléatoire à chaque appel.'));
    assert.ok(!String(h1).includes('secret123'), msg('le mot de passe n’apparaît pas en clair.', 'stockez uniquement le sel et le hash.'));
  });

  it('verifyPassword() : bon / mauvais mot de passe, valeur mal formée', T, async () => {
    const { hashPassword, verifyPassword } = await password();
    const h = await hashPassword('secret123');
    assert.equal(await verifyPassword('secret123', h), true, msg('verifyPassword(bon mot de passe) = true.', 'recalculez scrypt avec le même sel et la même longueur.'));
    assert.equal(await verifyPassword('secret124', h), false, msg('verifyPassword(mauvais mot de passe) = false.', 'timingSafeEqual sur les deux buffers.'));
    for (const bad of ['', 'n-importe-quoi', 'scrypt$zz$zz', 'scrypt$00$00']) {
      let value: unknown;
      try {
        value = await verifyPassword('secret123', bad);
      } catch (err) {
        if ((err as Error).message?.startsWith('TODO(')) throw err;
        value = err;
      }
      assert.equal(value, false, msg(`verifyPassword(…, ${JSON.stringify(bad)}) = false, sans exception.`, 'timingSafeEqual lève une erreur si les longueurs diffèrent : vérifiez-les avant.'));
    }
  });

  it('signJwt() produit un JWT HS256 standard ; verifyJwt() accepte un jeton standard', T, async () => {
    const { signJwt, verifyJwt } = await jwt();
    const now = Math.floor(Date.now() / 1000);
    const token = signJwt({ sub: 'p1', name: 'neo' }, SECRET, { expiresInSec: 3600 });
    const parts = String(token).split('.');
    assert.equal(parts.length, 3, msg('trois parties séparées par des points.', 'header.payload.signature.'));
    assert.ok(parts.every((p) => /^[A-Za-z0-9_-]+$/.test(p)), msg('chaque partie est en base64url (sans « = », « + » ni « / »).', 'Buffer.from(…).toString("base64url").'));
    const header = decodePart(parts[0]);
    const payload = decodePart(parts[1]);
    assert.equal(header.alg, 'HS256', msg('header.alg = "HS256".', '{ alg: "HS256", typ: "JWT" }.'));
    assert.ok(payload.sub === 'p1' && payload.name === 'neo', msg('le payload contient vos champs.', '{ ...payload, iat, exp }.'));
    assert.ok(typeof payload.exp === 'number' && Math.abs((payload.exp as number) - (now + 3600)) <= 2, msg('exp = maintenant + 3600, en secondes.', 'Math.floor(Date.now() / 1000).'));
    const back = verifyJwt(token, SECRET);
    assert.equal(back.sub, 'p1', msg('verifyJwt(signJwt(…)) renvoie le payload.', 'JSON.parse du payload décodé.'));
    const known = verifyJwt(KNOWN_TOKEN, SECRET);
    assert.equal(known.name, 'alice', msg('verifyJwt accepte un jeton HS256 standard (signé par une autre bibliothèque).', 'signature = HMAC-SHA256(secret, header + "." + payload) en base64url.'));
  });

  it('verifyJwt() rejette les jetons falsifiés ou mal formés (InvalidTokenError)', T, async () => {
    const { signJwt, verifyJwt, InvalidTokenError } = await jwt();
    const token = signJwt({ sub: 'p1', role: 'player' }, SECRET, { expiresInSec: 3600 });
    const [h, , s] = token.split('.');
    const forged = `${h}.${Buffer.from(JSON.stringify({ sub: 'p1', role: 'admin', exp: 4102444800 })).toString('base64url')}.${s}`;
    const noneAlg = `${Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url')}.${token.split('.')[1]}.`;
    const cases: [string, string, string][] = [
      [forged, SECRET, 'payload modifié'],
      [token, 'un-autre-secret-de-plus-de-32-caracteres', 'mauvais secret'],
      ['pas.un.jwt', SECRET, 'jeton mal formé'],
      ['abc', SECRET, 'une seule partie'],
      [noneAlg, SECRET, 'alg « none »'],
    ];
    for (const [t, secret, label] of cases) {
      await rejects(() => verifyJwt(t, secret), (e) => e instanceof InvalidTokenError, msg(`verifyJwt lève InvalidTokenError (${label}).`, 'recalculez la signature et comparez avec timingSafeEqual ; capturez les erreurs de décodage.'));
    }
  });

  it('verifyJwt() rejette un jeton expiré (horloge simulée)', T, async () => {
    const { signJwt, verifyJwt, InvalidTokenError } = await jwt();
    mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.UTC(2026, 0, 1) });
    try {
      const token = signJwt({ sub: 'p1' }, SECRET, { expiresInSec: 60 });
      mock.timers.tick(59_000);
      assert.equal(verifyJwt(token, SECRET).sub, 'p1', msg('jeton encore valide après 59 s.', 'comparez exp à Date.now() / 1000.'));
      mock.timers.tick(2_000);
      await rejects(() => verifyJwt(token, SECRET), (e) => e instanceof InvalidTokenError, msg('après 61 s, verifyJwt lève InvalidTokenError (jeton expiré).', 'exp ≤ maintenant → invalide.'));
    } finally {
      mock.timers.reset();
    }
  });

  it('loadConfig() : valeurs par défaut et ConfigError listant tous les problèmes', T, async () => {
    const { loadConfig, ConfigError } = await config();
    const cfg = loadConfig({ JWT_SECRET: SECRET });
    assert.deepEqual(cfg, { port: 3000, dbPath: './data/td.db', jwtSecret: SECRET, logLevel: 'info' }, msg('les valeurs par défaut { port: 3000, dbPath: "./data/td.db", jwtSecret, logLevel: "info" }.', 'env.PORT ?? "3000", etc.'));
    const custom = loadConfig({ JWT_SECRET: SECRET, PORT: '8080', DB_PATH: '/tmp/x.db', LOG_LEVEL: 'debug' });
    assert.deepEqual(custom, { port: 8080, dbPath: '/tmp/x.db', jwtSecret: SECRET, logLevel: 'debug' }, msg('PORT, DB_PATH et LOG_LEVEL sont lus (port converti en nombre).', 'Number(env.PORT).'));
    const err = await rejects(() => loadConfig({ PORT: 'abc', JWT_SECRET: 'court', LOG_LEVEL: 'bavard' }), (e) => e instanceof ConfigError, msg('une ConfigError pour une configuration invalide.', 'accumulez les problèmes dans un tableau, puis levez l’erreur à la fin.'));
    const text = `${(err as Error).message} ${JSON.stringify((err as { problems?: unknown }).problems ?? '')}`;
    for (const name of ['PORT', 'JWT_SECRET', 'LOG_LEVEL']) {
      assert.ok(text.includes(name), msg(`le message de ConfigError mentionne ${name} (tous les problèmes, pas seulement le premier).`, 'un message par variable invalide.'));
    }
    await rejects(() => loadConfig({}), (e) => e instanceof ConfigError, msg('JWT_SECRET absent → ConfigError.', 'JWT_SECRET est obligatoire.'));
  });

  it('inscription et connexion : POST /auth/register, POST /auth/login', T, async () => {
    await withApp(AUTH, async (app) => {
      const { player, token } = await register(app, 'trinity');
      assert.equal(player.name, 'trinity', msg('player.name = "trinity".', 'renvoyez le Player créé.'));
      assert.ok(!JSON.stringify(player).includes('scrypt'), msg('le hash du mot de passe n’est jamais renvoyé au client.', 'schéma de réponse Player (id, name, elo).'));
      const dup = await app.inject({ method: 'POST', url: '/auth/register', payload: { name: 'trinity', password: 'motdepasse-solide' } });
      expectError(dup, 409, 'CONFLICT', 'POST /auth/register avec un nom déjà pris', 'même règle que POST /players.');
      const short = await app.inject({ method: 'POST', url: '/auth/register', payload: { name: 'neo', password: 'court' } });
      expectError(short, 400, 'VALIDATION', 'POST /auth/register avec un mot de passe de moins de 8 caractères', 'schéma : password minLength 8.');
      const ok = await app.inject({ method: 'POST', url: '/auth/login', payload: { name: 'trinity', password: 'motdepasse-solide' } });
      expectStatus(ok, 200, 'POST /auth/login (bon mot de passe)', 'verifyPassword puis signJwt.');
      const body = bodyJson<{ token?: string }>(ok, 'POST /auth/login');
      assert.ok(typeof body.token === 'string' && body.token.split('.').length === 3, msg('{ token: <JWT> }.', 'signJwt({ sub: player.id, name }, secret, …).'));
      const { verifyJwt } = await jwt();
      assert.equal(verifyJwt(token, SECRET).sub, player.id, msg('le jeton contient sub = id du joueur.', 'payload { sub: player.id, name: player.name }.'));
      const bad = await app.inject({ method: 'POST', url: '/auth/login', payload: { name: 'trinity', password: 'mauvais-mdp' } });
      expectError(bad, 401, 'UNAUTHORIZED', 'POST /auth/login (mauvais mot de passe)', 'UnauthorizedError.');
      const unknown = await app.inject({ method: 'POST', url: '/auth/login', payload: { name: 'personne', password: 'mauvais-mdp' } });
      expectError(unknown, 401, 'UNAUTHORIZED', 'POST /auth/login (joueur inconnu)', 'même réponse que pour un mauvais mot de passe : on ne révèle pas quels noms existent.');
    });
  });

  it('POST /matches exige un Bearer token valide (401 UNAUTHORIZED)', T, async () => {
    await withApp(AUTH, async (app) => {
      const a = await register(app, 'neo');
      const b = await register(app, 'smith');
      const payload = { playerAId: a.player.id, playerBId: b.player.id, scoreA: 1 };
      const none = await app.inject({ method: 'POST', url: '/matches', payload });
      expectError(none, 401, 'UNAUTHORIZED', 'POST /matches sans en-tête Authorization', 'hook preHandler qui vérifie « Authorization: Bearer <jeton> ».');
      const bad = await app.inject({ method: 'POST', url: '/matches', payload, headers: { authorization: 'Bearer pas.un.jeton' } });
      expectError(bad, 401, 'UNAUTHORIZED', 'POST /matches avec un jeton invalide', 'InvalidTokenError → 401.');
      const ok = await app.inject({ method: 'POST', url: '/matches', payload, headers: { authorization: `Bearer ${a.token}` } });
      expectStatus(ok, 201, 'POST /matches avec un jeton valide', 'request.user = payload du jeton, puis la route du TD3.');
    });
  });

  it('rate limit : 5 tentatives de connexion par minute → 429 RATE_LIMITED', T, async () => {
    await withApp(AUTH, async (app) => {
      await register(app, 'cypher');
      for (let i = 1; i <= 5; i++) {
        const r = await app.inject({ method: 'POST', url: '/auth/login', payload: { name: 'cypher', password: 'mauvais-mdp' } });
        expectStatus(r, 401, `tentative n°${i} de POST /auth/login`, 'les 5 premières tentatives passent (et échouent en 401).');
      }
      const sixth = await app.inject({ method: 'POST', url: '/auth/login', payload: { name: 'cypher', password: 'motdepasse-solide' } });
      expectError(sixth, 429, 'RATE_LIMITED', '6e tentative de POST /auth/login dans la minute', '@fastify/rate-limit (max 5, timeWindow 1 minute) sur cette route ; le setErrorHandler traduit 429.');
    });
  });

  it('WebSocket du chat : ?token= obligatoire (fermeture 4401)', T, async () => {
    await withApp(AUTH, async (app) => {
      const { token } = await register(app, 'oracle');
      const base = await listen(app);
      const anon = await connectWs(wsUrl(base, '/ws/chat/r?name=pirate'));
      const closed = await deadline(anon.closed, 3000, msg('la connexion sans jeton est fermée.', 'socket.close(4401, …) si le jeton est absent ou invalide.'));
      assert.equal(closed.code, 4401, msg(`fermeture avec le code 4401 sans jeton, reçu ${closed.code}.`, 'socket.close(4401, "Non authentifié").'));
      const forged = await connectWs(wsUrl(base, '/ws/chat/r?token=faux.jeton.ici'));
      const closed2 = await deadline(forged.closed, 3000, msg('la connexion avec un faux jeton est fermée.', 'verifyJwt dans le handler (ou un hook preValidation).'));
      assert.equal(closed2.code, 4401, msg('code 4401 pour un jeton invalide.', 'même traitement que l’absence de jeton.'));
      const ok = await connectWs(wsUrl(base, `/ws/chat/r?token=${encodeURIComponent(token)}`));
      try {
        const joined = await ok.waitFor((m) => m.type === 'joined', 2000, '{ type: "joined" } avec un jeton valide');
        assert.equal(joined.name, 'oracle', msg('le nom affiché vient du jeton (pas de ?name=).', 'name = payload.name du JWT.'));
      } finally {
        ok.close();
      }
    });
  });

  it('app.close() ferme les WebSocket (1001) et les flux SSE', T, async () => {
    const mod = await load(() => import('../src/app.ts'), 'src/app.ts', ['buildApp']);
    const app = mod.buildApp();
    let closedApp = false;
    try {
      const base = await listen(app);
      const ws = await connectWs(wsUrl(base, '/ws/chat/r?name=alice'));
      await ws.waitFor((m) => m.type === 'joined', 2000, 'joined');
      const sse = await connectSse(`${base}/events/leaderboard`);
      await sse.next(2000, 'événement initial SSE');
      await deadline(app.close(), 5000, msg('app.close() se termine même avec des clients WebSocket et SSE connectés.', 'fermez vous-même les connexions dans les hooks preClose / onClose.'));
      closedApp = true;
      const c = await deadline(ws.closed, 2000, msg('le client WebSocket est déconnecté par app.close().', 'option preClose de @fastify/websocket.'));
      assert.equal(c.code, 1001, msg(`code de fermeture 1001 (« going away »), reçu ${c.code}.`, 'client.close(1001, "Arrêt du serveur").'));
      await deadline(sse.ended, 2000, msg('le flux SSE est terminé par app.close().', 'gardez la liste des connexions SSE et appelez close() dans un hook preClose (onClose arrive trop tard : le serveur attend déjà la fin des connexions).'));
    } finally {
      if (!closedApp) await deadline(app.close(), 3000, 'close').catch(() => {});
    }
  });

  it('src/server.ts refuse de démarrer avec une configuration invalide', { timeout: 15_000 }, async () => {
    const env: NodeJS.ProcessEnv = { ...process.env, PORT: 'abc', DB_PATH: join(tempDir(), 'srv.db') };
    delete env.JWT_SECRET;
    delete env.NODE_TEST_CONTEXT;
    const r = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', 'src/server.ts'], { cwd: ROOT, env, encoding: 'utf8', timeout: 8000 });
    rethrowTodoText(r.stderr);
    assert.equal(r.status, 1, msg(`node src/server.ts sans JWT_SECRET s’arrête avec le code 1, reçu ${r.status === null ? 'aucun (le serveur a démarré)' : r.status}.`, 'loadConfig() au démarrage ; en cas de ConfigError : console.error + process.exit(1).'));
    assert.ok(/JWT_SECRET/.test(r.stderr) && /PORT/.test(r.stderr), msg('le message d’erreur (stderr) cite JWT_SECRET et PORT.', 'affichez err.message de la ConfigError.'));
    assert.ok(!/^\s+at /m.test(r.stderr), msg('un message lisible, sans stack trace.', 'console.error(err.message).'));
  });

  it('Dockerfile multi-stage et .dockerignore', T, async () => {
    const path = join(ROOT, 'Dockerfile');
    assert.ok(existsSync(path), msg('un fichier Dockerfile à la racine du projet.', 'voir la section Docker de l’énoncé.'));
    const text = readFileSync(path, 'utf8');
    const froms = text.match(/^\s*FROM\s+/gim) ?? [];
    assert.ok(froms.length >= 2, msg(`un build multi-stage (au moins 2 FROM), trouvé ${froms.length}.`, 'une étape pour installer, une étape finale légère.'));
    assert.ok(/FROM\s+node:24-alpine/i.test(text), msg('image de base node:24-alpine.', 'FROM node:24-alpine AS …'));
    assert.ok(/^\s*USER\s+node\s*$/im.test(text), msg('l’image finale tourne avec l’utilisateur node (USER node).', 'ne lancez pas le serveur en root.'));
    assert.ok(/--prod/.test(text), msg('seules les dépendances de production sont installées (pnpm install --prod).', 'pas de TypeScript ni d’ESLint dans l’image finale.'));
    const ignore = join(ROOT, '.dockerignore');
    assert.ok(existsSync(ignore) && /node_modules/.test(readFileSync(ignore, 'utf8')), msg('un .dockerignore qui exclut node_modules.', 'sinon le contexte de build envoie des centaines de Mo.'));
  });
});
