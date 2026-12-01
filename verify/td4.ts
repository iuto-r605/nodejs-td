import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import {
  T,
  msg,
  load,
  withApp,
  listen,
  expectStatus,
  bodyJson,
  connectWs,
  connectSse,
  eventually,
  flush,
  activeTimeouts,
  sleep,
  deadline,
} from './helpers.ts';
import type { WsClient } from './helpers.ts';

const readyCheck = () => load(() => import('../src/realtime/ready-check.ts'), 'src/realtime/ready-check.ts', ['createReadyCheck']);
const rooms = () => load(() => import('../src/realtime/rooms.ts'), 'src/realtime/rooms.ts', ['RoomManager']);
const sse = () => load(() => import('../src/realtime/sse.ts'), 'src/realtime/sse.ts', ['openSse']);

function busOf(app: FastifyInstance): EventEmitter {
  const bus = (app as unknown as { bus?: unknown }).bus;
  assert.ok(bus instanceof EventEmitter, msg('app.bus est un EventEmitter (EventBus).', 'app.decorate("bus", new EventBus()) dans buildApp.'));
  return bus;
}

async function createPlayer(app: FastifyInstance, name: string): Promise<{ id: string }> {
  const r = await app.inject({ method: 'POST', url: '/players', payload: { name } });
  expectStatus(r, 201, `POST /players ${name}`, 'route du TD2.');
  return bodyJson<{ id: string }>(r, 'POST /players');
}

/** Enregistre les événements émis par un ready check. */
function record(rc: EventEmitter) {
  const events: { name: string; payload: unknown }[] = [];
  for (const name of ['ready', 'failed', 'cancelled']) rc.on(name, (payload: unknown) => events.push({ name, payload }));
  return events;
}

function settledFlag(p: Promise<unknown>) {
  const state = { settled: false, value: undefined as unknown };
  p.then((v) => {
    state.settled = true;
    state.value = v;
  });
  return state;
}

const wsUrl = (base: string, path: string) => base.replace('http://', 'ws://') + path;

describe('TD4 — Événements, timers & temps réel', () => {
  it('app.bus émet match:recorded après POST /matches', T, async () => {
    await withApp(undefined, async (app) => {
      const bus = busOf(app);
      const a = await createPlayer(app, 'neo');
      const b = await createPlayer(app, 'smith');
      const seen: unknown[] = [];
      bus.on('match:recorded', (m: unknown) => seen.push(m));
      const res = await app.inject({ method: 'POST', url: '/matches', payload: { playerAId: a.id, playerBId: b.id, scoreA: 1 } });
      expectStatus(res, 201, 'POST /matches', 'route du TD3.');
      const body = bodyJson<{ match: { id: string } }>(res, 'POST /matches');
      assert.equal(seen.length, 1, msg('un seul événement match:recorded par match enregistré.', 'app.bus.emit("match:recorded", match) après recordMatch.'));
      assert.equal((seen[0] as { id?: string })?.id, body.match.id, msg('le payload de match:recorded est le MatchRecord enregistré.', 'émettez l’objet renvoyé par recordMatch.'));
    });
  });

  it('ready check : tous acceptent → « ready » (une seule fois)', T, async () => {
    const { createReadyCheck } = await readyCheck();
    mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] });
    try {
      const rc = createReadyCheck(['a', 'b', 'c'], 10_000);
      assert.ok(rc instanceof EventEmitter, msg('createReadyCheck() renvoie un EventEmitter.', 'class … extends EventEmitter.'));
      const events = record(rc);
      const state = settledFlag(rc.result);
      rc.accept('a');
      rc.accept('b');
      rc.accept('a');
      await flush();
      assert.equal(state.settled, false, msg('pas de résultat tant que tout le monde n’a pas accepté (accepter 2 fois ne compte qu’une fois).', 'un Set des ids ayant accepté.'));
      rc.accept('c');
      await flush();
      assert.deepEqual(state.value, { status: 'ready' }, msg('result résolue avec { status: "ready" }.', 'résolvez la promesse quand le dernier accepte.'));
      rc.accept('c');
      rc.decline('a');
      mock.timers.tick(20_000);
      await flush();
      assert.deepEqual(events, [{ name: 'ready', payload: { status: 'ready' } }], msg('un seul événement « ready » avec { status: "ready" } ; rien après.', 'un drapeau « terminé » : ignorez les appels suivants.'));
    } finally {
      mock.timers.reset();
    }
  });

  it('ready check : un refus fait échouer immédiatement', T, async () => {
    const { createReadyCheck } = await readyCheck();
    mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] });
    try {
      const rc = createReadyCheck(['a', 'b', 'c'], 10_000);
      const events = record(rc);
      rc.accept('a');
      rc.decline('b');
      const expected = { status: 'failed', declined: ['b'], timedOut: [] };
      assert.deepEqual(await rc.result, expected, msg('result = { status: "failed", declined: ["b"], timedOut: [] }.', 'un refus termine tout de suite le ready check.'));
      rc.decline('c');
      mock.timers.tick(20_000);
      await flush();
      assert.deepEqual(events, [{ name: 'failed', payload: expected }], msg('un seul événement « failed », payload = le résultat.', 'émettez une seule fois.'));
    } finally {
      mock.timers.reset();
    }
  });

  it('ready check : expiration après timeoutMs (horloge simulée)', T, async () => {
    const { createReadyCheck } = await readyCheck();
    mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] });
    try {
      const rc = createReadyCheck(['a', 'b', 'c'], 10_000);
      const events = record(rc);
      const state = settledFlag(rc.result);
      rc.accept('b');
      rc.accept('inconnu');
      mock.timers.tick(9_999);
      await flush();
      assert.equal(state.settled, false, msg('toujours en attente à 9 999 ms.', 'setTimeout(…, timeoutMs).'));
      mock.timers.tick(1);
      await flush();
      const expected = { status: 'failed', declined: [], timedOut: ['a', 'c'] };
      assert.deepEqual(state.value, expected, msg('à 10 000 ms : { status: "failed", declined: [], timedOut: ["a", "c"] }.', 'timedOut = participants qui n’ont pas accepté (un id inconnu est ignoré).'));
      assert.deepEqual(events.map((e) => e.name), ['failed'], msg('un événement « failed ».', 'emit("failed", résultat).'));
    } finally {
      mock.timers.reset();
    }
  });

  it('ready check : cancel() et nettoyage du timer', T, async () => {
    const { createReadyCheck } = await readyCheck();
    const before = activeTimeouts();
    const rc = createReadyCheck(['a', 'b'], 60_000);
    rc.accept('a');
    rc.accept('b');
    await deadline(rc.result, 1000, msg('result résolue dès que tous ont accepté.', 'resolve() immédiat.'));
    assert.ok(activeTimeouts() <= before, msg('le timer est supprimé quand tout le monde a accepté.', 'clearTimeout à la fin du ready check.'));
    const rc2 = createReadyCheck(['a', 'b'], 60_000);
    rc2.cancel();
    assert.deepEqual(await deadline(rc2.result, 1000, 'cancel() ne résout pas result'), { status: 'cancelled' }, msg('cancel() → { status: "cancelled" }.', 'même fonction de fin que les autres cas.'));
    assert.ok(activeTimeouts() <= before, msg('le timer est supprimé après cancel().', 'clearTimeout.'));
  });

  it('RoomManager : join, broadcast (sauf émetteur), leave, size', T, async () => {
    const { RoomManager } = await rooms();
    const rm = new RoomManager();
    const inbox: Record<string, string[]> = { a: [], b: [], c: [] };
    const client = (id: string) => ({ id, send: (d: string) => inbox[id].push(d) });
    rm.join('r1', client('a'));
    rm.join('r1', client('b'));
    rm.join('r2', client('c'));
    assert.equal(rm.size('r1'), 2, msg('size("r1") = 2.', 'nombre de clients du salon.'));
    rm.broadcast('r1', { type: 'hello' });
    assert.deepEqual(inbox, { a: ['{"type":"hello"}'], b: ['{"type":"hello"}'], c: [] }, msg('broadcast("r1", msg) envoie le JSON aux seuls membres de r1.', 'JSON.stringify une fois, puis send à chacun.'));
    rm.broadcast('r1', { type: 'x' }, 'a');
    assert.deepEqual(inbox.a.length, 1, msg('broadcast(…, exceptId) n’envoie rien à exceptId.', 'sautez le client dont l’id vaut exceptId.'));
    assert.equal(inbox.b.length, 2, msg('les autres membres reçoivent le message.', 'boucle sur les clients.'));
    rm.leave('r1', 'a');
    rm.leave('r1', 'b');
    assert.equal(rm.size('r1'), 0, msg('size = 0 quand tout le monde est parti.', 'supprimez le salon vide.'));
    assert.equal(rm.size('jamais-vu'), 0, msg('size(salon inexistant) = 0.', 'pas d’exception.'));
    rm.broadcast('jamais-vu', { type: 'x' });
  });

  it('openSse() : en-têtes, heartbeat « : ping », send() et onClose()', T, async () => {
    const { openSse } = await sse();
    const app = Fastify();
    let closed = 0;
    let setupError: unknown;
    app.get('/sse', (request, reply) => {
      try {
        const conn = openSse(reply, { heartbeatMs: 50 });
        conn.onClose(() => closed++);
        conn.send('hello', { n: 1 });
      } catch (err) {
        setupError = err;
        reply.code(500).send({ error: String((err as Error).message) });
      }
    });
    try {
      const base = await listen(app);
      const client = await connectSse(`${base}/sse`);
      if (setupError) throw setupError;
      assert.match(client.response.headers.get('content-type') ?? '', /text\/event-stream/, msg('content-type: text/event-stream.', 'reply.raw.writeHead(200, {…}).'));
      assert.match(client.response.headers.get('cache-control') ?? '', /no-cache/, msg('cache-control: no-cache.', 'en-tête cache-control.'));
      const ev = await client.next(1000, 'l’événement « hello »');
      assert.deepEqual({ event: ev.event, data: JSON.parse(ev.data) }, { event: 'hello', data: { n: 1 } }, msg('« event: hello » puis « data: {"n":1} ».', 'format : event: …\\ndata: …\\n\\n.'));
      const pinged = await eventually(() => client.comments.some((c) => c === 'ping'), 1000);
      assert.ok(pinged, msg('un commentaire « : ping » toutes les heartbeatMs ms.', 'setInterval qui écrit « : ping\\n\\n ».'));
      client.close();
      assert.ok(await eventually(() => closed === 1, 1500), msg('le callback onClose est appelé une fois quand le client se déconnecte.', 'reply.raw.on("close", …).'));
    } finally {
      await deadline(app.close(), 3000, 'close').catch(() => {});
    }
  });

  it('WebSocket /ws/chat/:room : joined et message diffusés au salon', T, async () => {
    await withApp(undefined, async (app) => {
      const base = await listen(app);
      const clients: WsClient[] = [];
      try {
        const alice = await connectWs(wsUrl(base, '/ws/chat/salle1?name=alice'));
        clients.push(alice);
        assert.equal(alice.ws.readyState, WebSocket.OPEN, msg('la connexion WebSocket à /ws/chat/salle1?name=alice est acceptée.', 'app.get("/ws/chat/:room", { websocket: true }, …) avec @fastify/websocket.'));
        const j1 = await alice.waitFor((m) => m.type === 'joined', 2000, '{ type: "joined", name: "alice" } pour alice elle-même');
        assert.equal(j1.name, 'alice', msg('{ type: "joined", name: "alice" }.', 'le nom vient de ?name=.'));
        const bob = await connectWs(wsUrl(base, '/ws/chat/salle1?name=bob'));
        clients.push(bob);
        const j2 = await alice.waitFor((m) => m.type === 'joined', 2000, '{ type: "joined", name: "bob" } chez alice');
        assert.equal(j2.name, 'bob', msg('alice est prévenue de l’arrivée de bob.', 'broadcast à tout le salon.'));
        const other = await connectWs(wsUrl(base, '/ws/chat/salle2?name=carol'));
        clients.push(other);
        bob.send({ type: 'say', text: 'salut' });
        for (const [who, c] of [
          ['alice', alice],
          ['bob', bob],
        ] as const) {
          const m = await c.waitFor((x) => x.type === 'message', 2000, `{ type: "message" } chez ${who}`);
          assert.ok(
            m.from === 'bob' && m.text === 'salut' && typeof m.at === 'string' && !Number.isNaN(Date.parse(String(m.at))),
            msg(`{ type: "message", from: "bob", text: "salut", at: <date ISO> } chez ${who}, reçu ${JSON.stringify(m)}.`, 'at = new Date().toISOString().'),
          );
        }
        await sleep(100);
        assert.ok(!other.received.some((m) => m.type === 'message'), msg('un client d’un autre salon ne reçoit pas le message.', 'diffusez uniquement dans le salon de l’émetteur.'));
      } finally {
        clients.forEach((c) => c.close());
      }
    });
  });

  it('WebSocket : message invalide → erreur à l’émetteur seulement', T, async () => {
    await withApp(undefined, async (app) => {
      const base = await listen(app);
      const alice = await connectWs(wsUrl(base, '/ws/chat/r?name=alice'));
      const bob = await connectWs(wsUrl(base, '/ws/chat/r?name=bob'));
      try {
        await alice.waitFor((m) => m.type === 'joined' && m.name === 'bob', 2000, 'joined de bob');
        for (const bad of ['pas du json', { type: 'say' }, { type: 'inconnu', text: 'x' }, { type: 'say', text: '' }]) {
          bob.send(bad);
          const err = await bob.waitFor((m) => m.type === 'error', 2000, `{ type: "error" } pour ${JSON.stringify(bad)}`);
          assert.ok(err.code === 'VALIDATION' && typeof err.message === 'string', msg(`{ type: "error", code: "VALIDATION", message } pour ${JSON.stringify(bad)}.`, 'try/catch autour de JSON.parse + vérification du type et du texte.'));
        }
        alice.send({ type: 'say', text: 'ok' });
        const next = await alice.waitFor((m) => m.type !== 'joined', 2000, 'le message d’alice');
        assert.equal(next.type, 'message', msg('alice ne reçoit aucune erreur destinée à bob.', 'répondez uniquement sur la socket de l’émetteur (socket.send).'));
      } finally {
        alice.close();
        bob.close();
      }
    });
  });

  it('WebSocket : « left » diffusé à la déconnexion', T, async () => {
    await withApp(undefined, async (app) => {
      const base = await listen(app);
      const alice = await connectWs(wsUrl(base, '/ws/chat/r?name=alice'));
      const bob = await connectWs(wsUrl(base, '/ws/chat/r?name=bob'));
      try {
        await alice.waitFor((m) => m.type === 'joined' && m.name === 'bob', 2000, 'joined de bob');
        bob.close();
        const left = await alice.waitFor((m) => m.type === 'left', 2000, '{ type: "left", name: "bob" }');
        assert.equal(left.name, 'bob', msg('{ type: "left", name: "bob" } quand bob se déconnecte.', 'socket.on("close", …) : leave + broadcast.'));
      } finally {
        alice.close();
      }
    });
  });

  it('SSE /events/leaderboard : top 10 à la connexion puis après chaque match', T, async () => {
    await withApp(undefined, async (app) => {
      const a = await createPlayer(app, 'neo');
      const b = await createPlayer(app, 'smith');
      const base = await listen(app);
      const client = await connectSse(`${base}/events/leaderboard`);
      try {
        assert.equal(client.response.status, 200, msg('GET /events/leaderboard → 200.', 'route SSE avec openSse.'));
        const first = await client.next(2000, 'un premier événement « leaderboard » à la connexion');
        assert.equal(first.event, 'leaderboard', msg('event: leaderboard.', 'conn.send("leaderboard", …).'));
        const entries = JSON.parse(first.data) as { name: string; elo: number; rank: number }[];
        assert.ok(Array.isArray(entries) && entries.length === 2 && entries.every((e) => e.elo === 1200), msg('data = tableau de LeaderboardEntry (top 10).', 'items de la page 1 du classement (pageSize 10).'));
        const res = await app.inject({ method: 'POST', url: '/matches', payload: { playerAId: b.id, playerBId: a.id, scoreA: 1 } });
        expectStatus(res, 201, 'POST /matches', 'route du TD3.');
        const second = await client.next(2000, 'un nouvel événement « leaderboard » après POST /matches');
        const top = JSON.parse(second.data) as { name: string; elo: number }[];
        assert.deepEqual(top.map((e) => [e.name, e.elo]), [['smith', 1216], ['neo', 1184]], msg('le classement à jour (smith 1216, neo 1184).', 'écoutez app.bus « match:recorded » et renvoyez le top 10.'));
      } finally {
        client.close();
      }
    });
  });

  it('SSE : le listener match:recorded est retiré à la déconnexion', T, async () => {
    await withApp(undefined, async (app) => {
      const bus = busOf(app);
      const base = await listen(app);
      const initial = bus.listenerCount('match:recorded');
      const c1 = await connectSse(`${base}/events/leaderboard`);
      const c2 = await connectSse(`${base}/events/leaderboard`);
      await c1.next(2000, 'événement initial');
      await c2.next(2000, 'événement initial');
      assert.equal(bus.listenerCount('match:recorded'), initial + 2, msg('un listener match:recorded par client SSE connecté.', 'app.bus.on("match:recorded", …) dans la route.'));
      c1.close();
      c2.close();
      const ok = await eventually(() => bus.listenerCount('match:recorded') === initial, 2000);
      assert.ok(ok, msg(`le nombre de listeners revient à ${initial} quand les clients se déconnectent (actuel : ${bus.listenerCount('match:recorded')}).`, 'app.bus.off(…) dans onClose : sinon fuite mémoire.'));
    });
  });
});
