/**
 * Outils partagés par les suites de vérification.
 * Vous n'avez pas besoin de modifier ce fichier.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';

export const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** Options communes à tous les tests (délai maximal). */
export const T = { timeout: 10_000 };

/** Construit le message d'échec « Attendu / Indice ». */
export function msg(attendu: string, indice: string): string {
  return `Attendu : ${attendu}\nIndice : ${indice}`;
}

/**
 * Charge un module de l'étudiant et vérifie qu'il exporte les noms demandés.
 * Un fichier absent ou qui ne se charge pas donne un échec lisible au lieu d'un crash.
 */
export async function load<M>(importer: () => Promise<M>, file: string, exportsNeeded: string[] = []): Promise<M> {
  let mod: M;
  try {
    mod = await importer();
  } catch (err) {
    const e = err as { code?: string; message?: string };
    if (e.code === 'ERR_MODULE_NOT_FOUND' && e.message?.includes(file.split('/').pop() ?? file)) {
      throw new Error(msg(`le fichier ${file} existe.`, 'respectez exactement le nom et l’emplacement indiqués dans l’énoncé.'));
    }
    if (e.message?.startsWith('TODO(')) throw err;
    throw new Error(
      msg(`le module ${file} se charge sans erreur.`, `il plante au chargement : ${e.message?.split('\n')[0] ?? String(err)}`),
    );
  }
  for (const name of exportsNeeded) {
    if ((mod as Record<string, unknown>)[name] === undefined) {
      throw new Error(msg(`${file} exporte « ${name} ».`, 'vérifiez le nom exact et le mot-clé export.'));
    }
  }
  return mod;
}

/** Dossier temporaire unique, supprimé à la fin du processus. */
export function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'nodejs-td-verify-'));
  process.on('exit', () => {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      /* fichier encore ouvert sous Windows : tant pis */
    }
  });
  return dir;
}

/** Nombre de timers actifs (réels) dans le processus. */
export function activeTimeouts(): number {
  return process.getActiveResourcesInfo().filter((r) => r === 'Timeout').length;
}

/** Rejette avec `message` si `promise` ne se termine pas avant `ms` (timer réel, non bloquant). */
export function deadline<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
    timer.unref();
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** Pause réelle (non mockée tant que `setTimeout` n'est pas simulé). */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Laisse passer quelques tours de boucle (microtâches + setImmediate). */
export async function flush(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise<void>((resolve) => setImmediate(resolve));
}

// ---------------------------------------------------------------------------
// Application Fastify
// ---------------------------------------------------------------------------

export interface AppOptions {
  db?: unknown;
  auth?: { jwtSecret: string };
}

/** Construit l'app via `buildApp` (src/app.ts), exécute `fn`, puis ferme l'app. */
export async function withApp<R>(options: AppOptions | undefined, fn: (app: FastifyInstance) => Promise<R>): Promise<R> {
  const mod = await load(() => import('../src/app.ts'), 'src/app.ts', ['buildApp']);
  const build = mod.buildApp as unknown as (opts?: AppOptions) => FastifyInstance | Promise<FastifyInstance>;
  const app = await build(options);
  assert.ok(
    app && typeof (app as FastifyInstance).inject === 'function',
    msg('buildApp() renvoie une instance Fastify.', 'return app; à la fin de buildApp (sans appeler listen).'),
  );
  try {
    await app.ready();
    return await fn(app);
  } finally {
    await deadline(app.close(), 5000, 'app.close() ne se termine pas').catch(() => {});
  }
}

/** Démarre l'app sur un port libre et renvoie son URL de base (http://127.0.0.1:PORT). */
export async function listen(app: FastifyInstance): Promise<string> {
  await app.listen({ port: 0, host: '127.0.0.1' });
  const address = app.server.address();
  if (!address || typeof address === 'string') throw new Error('Adresse du serveur introuvable');
  return `http://127.0.0.1:${address.port}`;
}

export interface Res {
  statusCode: number;
  headers: Record<string, string | string[] | number | undefined>;
  body: string;
  json<T = unknown>(): T;
}

/** Si la réponse trahit un stub `TODO(...)`, on le remonte tel quel (« Pas encore implémenté »). */
export function rethrowTodo(res: Res): void {
  const m = /TODO\(TD\d\)[^"\\]*/.exec(res.body);
  if (m) throw new Error(m[0]);
}

function short(body: string): string {
  return body.length > 200 ? `${body.slice(0, 200)}…` : body || '(vide)';
}

/** Vérifie le code de statut, avec un message lisible. */
export function expectStatus(res: Res, expected: number, what: string, indice: string): void {
  rethrowTodo(res);
  assert.equal(
    res.statusCode,
    expected,
    msg(`${what} → statut ${expected}, reçu ${res.statusCode} (corps : ${short(res.body)}).`, indice),
  );
}

/** Parse le corps JSON d'une réponse, avec un message lisible. */
export function bodyJson<T = Record<string, unknown>>(res: Res, what: string): T {
  try {
    return JSON.parse(res.body) as T;
  } catch {
    throw new Error(msg(`${what} : un corps JSON.`, `reçu : ${short(res.body)}`));
  }
}

/** Vérifie le format d'erreur unique { error: { code, message } }. */
export function expectError(res: Res, status: number, code: string, what: string, indice: string): void {
  expectStatus(res, status, what, indice);
  const body = bodyJson<{ error?: { code?: unknown; message?: unknown } }>(res, what);
  assert.ok(
    body.error && body.error.code === code && typeof body.error.message === 'string',
    msg(
      `${what} → corps { "error": { "code": "${code}", "message": "…" } }, reçu ${short(res.body)}.`,
      'le setErrorHandler doit produire le format d’erreur unique pour toutes les erreurs.',
    ),
  );
}

// ---------------------------------------------------------------------------
// Client WebSocket (WebSocket global de Node 24)
// ---------------------------------------------------------------------------

export interface WsClient {
  ws: WebSocket;
  /** Prochain message JSON reçu (ou rejet après `ms`). */
  next(ms?: number, what?: string): Promise<Record<string, unknown>>;
  /** Attend un message vérifiant `pred` (les autres sont ignorés). */
  waitFor(pred: (m: Record<string, unknown>) => boolean, ms?: number, what?: string): Promise<Record<string, unknown>>;
  /** Tous les messages reçus depuis la connexion. */
  received: Record<string, unknown>[];
  closed: Promise<{ code: number; reason: string }>;
  send(data: unknown): void;
  close(): void;
}

export function connectWs(url: string): Promise<WsClient> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const received: Record<string, unknown>[] = [];
    const queue: Record<string, unknown>[] = [];
    const waiters: ((m: Record<string, unknown>) => void)[] = [];
    let opened = false;
    let resolveClosed: (v: { code: number; reason: string }) => void = () => {};
    const closed = new Promise<{ code: number; reason: string }>((r) => (resolveClosed = r));

    ws.addEventListener('message', (ev) => {
      let data: Record<string, unknown>;
      try {
        data = JSON.parse(String(ev.data)) as Record<string, unknown>;
      } catch {
        data = { __raw: String(ev.data) };
      }
      received.push(data);
      const w = waiters.shift();
      if (w) w(data);
      else queue.push(data);
    });
    ws.addEventListener('close', (ev) => {
      resolveClosed({ code: ev.code, reason: ev.reason });
      if (!opened) {
        // Fermé avant ouverture complète : on résout quand même pour pouvoir lire le code.
        resolve(client);
      }
    });
    ws.addEventListener('error', () => {
      if (!opened) {
        // Laisse l'événement close arriver ; s'il n'arrive pas, on rejette.
        setTimeout(() => reject(new Error(msg(`connexion WebSocket à ${url} établie.`, 'la route WebSocket est-elle enregistrée ?'))), 500).unref();
      }
    });
    ws.addEventListener('open', () => {
      opened = true;
      resolve(client);
    });

    function next(ms = 2000, what = 'un message du serveur'): Promise<Record<string, unknown>> {
      const m = queue.shift();
      if (m) return Promise.resolve(m);
      return new Promise((res, rej) => {
        const timer = setTimeout(() => {
          const i = waiters.indexOf(w);
          if (i >= 0) waiters.splice(i, 1);
          rej(new Error(msg(`${what} (rien reçu en ${ms} ms).`, 'vérifiez le type et le format JSON des messages envoyés.')));
        }, ms);
        const w = (data: Record<string, unknown>) => {
          clearTimeout(timer);
          res(data);
        };
        waiters.push(w);
      });
    }

    async function waitFor(pred: (m: Record<string, unknown>) => boolean, ms = 2000, what = 'un message du serveur') {
      const start = Date.now();
      for (;;) {
        const remaining = ms - (Date.now() - start);
        if (remaining <= 0) throw new Error(msg(`${what} (non reçu en ${ms} ms).`, 'vérifiez le type et le format JSON des messages envoyés.'));
        const m = await next(remaining, what);
        if (pred(m)) return m;
      }
    }

    const client: WsClient = {
      ws,
      next,
      waitFor,
      received,
      closed,
      send: (data) => ws.send(typeof data === 'string' ? data : JSON.stringify(data)),
      close: () => ws.close(),
    };
  });
}

// ---------------------------------------------------------------------------
// Client SSE (fetch + lecture du flux)
// ---------------------------------------------------------------------------

export interface SseEvent {
  event: string;
  data: string;
}

export interface SseClient {
  response: Response;
  next(ms?: number, what?: string): Promise<SseEvent>;
  comments: string[];
  /** Résolu quand le serveur termine le flux. */
  ended: Promise<void>;
  close(): void;
}

export async function connectSse(url: string): Promise<SseClient> {
  const controller = new AbortController();
  const response = await fetch(url, { signal: controller.signal, headers: { accept: 'text/event-stream' } });
  const queue: SseEvent[] = [];
  const waiters: ((e: SseEvent) => void)[] = [];
  const comments: string[] = [];
  let buffer = '';

  const ended = (async () => {
    if (!response.body) return;
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let idx: number;
        while ((idx = buffer.search(/\r?\n\r?\n/)) !== -1) {
          const block = buffer.slice(0, idx);
          buffer = buffer.slice(idx).replace(/^\r?\n\r?\n/, '');
          let event = 'message';
          const data: string[] = [];
          let hasField = false;
          for (const line of block.split(/\r?\n/)) {
            if (line.startsWith(':')) comments.push(line.slice(1).trim());
            else if (line.startsWith('event:')) {
              event = line.slice(6).trim();
              hasField = true;
            } else if (line.startsWith('data:')) {
              data.push(line.slice(5).replace(/^ /, ''));
              hasField = true;
            }
          }
          if (hasField) {
            const e = { event, data: data.join('\n') };
            const w = waiters.shift();
            if (w) w(e);
            else queue.push(e);
          }
        }
      }
    } catch {
      /* flux interrompu (abort) */
    }
  })();

  function next(ms = 2000, what = 'un événement SSE'): Promise<SseEvent> {
    const e = queue.shift();
    if (e) return Promise.resolve(e);
    return new Promise((res, rej) => {
      const timer = setTimeout(() => {
        const i = waiters.indexOf(w);
        if (i >= 0) waiters.splice(i, 1);
        rej(new Error(msg(`${what} (rien reçu en ${ms} ms).`, 'format SSE : « event: nom\\ndata: json\\n\\n ».')));
      }, ms);
      const w = (ev: SseEvent) => {
        clearTimeout(timer);
        res(ev);
      };
      waiters.push(w);
    });
  }

  return { response, next, comments, ended, close: () => controller.abort() };
}

/** Attend que `cond()` devienne vrai (sondage toutes les 20 ms). */
export async function eventually(cond: () => boolean, ms: number): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < ms) {
    if (cond()) return true;
    await sleep(20);
  }
  return cond();
}

/**
 * Vérifie qu'une promesse (ou une fonction) rejette, en vérifiant l'erreur avec `pred`.
 * Une erreur `TODO(...)` est remontée telle quelle (« Pas encore implémenté »).
 */
export async function rejects(
  action: Promise<unknown> | (() => unknown),
  pred: ((err: unknown) => boolean) | undefined,
  message: string,
): Promise<unknown> {
  let error: unknown;
  let threw = false;
  try {
    await (typeof action === 'function' ? action() : action);
  } catch (err) {
    threw = true;
    error = err;
  }
  if (threw && error instanceof Error && error.message.startsWith('TODO(')) throw error;
  assert.ok(threw, message);
  if (pred) assert.ok(pred(error), message);
  return error;
}

/** Lève l'erreur TODO si une sortie de processus en contient une. */
export function rethrowTodoText(text: string): void {
  const m = /TODO\(TD\d\)[^\r\n"]*/.exec(text);
  if (m) throw new Error(m[0]);
}
