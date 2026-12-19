# TD4 — Événements, timers & temps réel

**Durée : 1h30**, dont 15 minutes pour le questionnaire Q1 (10 min, individuel et sans aide, sur les TD1 à TD3) et sa correction collective.

## Objectifs

- Découpler l'application avec un **bus d'événements** (`EventEmitter`) et éviter les fuites de listeners.
- Gérer des **timers annulables** et les tester avec une horloge simulée.
- Écrire le **ready check** d'Arena : N joueurs ont 10 s pour accepter un match.
- Pousser des données au client en temps réel : **WebSocket** (bidirectionnel) et **SSE** (serveur → client).

## 1. `EventEmitter` (10 min)

```ts
import { EventEmitter } from 'node:events';

const porte = new EventEmitter();
const onSonne = (qui: string) => console.log(`${qui} sonne`);
porte.on('sonnette', onSonne);           // à chaque émission
porte.once('ouverte', () => {});          // une seule fois
porte.emit('sonnette', 'le facteur');     // appelle les listeners de façon SYNCHRONE
porte.off('sonnette', onSonne);           // retire CE listener (il faut garder la référence)
porte.listenerCount('sonnette');          // 0
```

::: warning Fuite de listeners
Un listener ajouté à chaque requête et jamais retiré reste en mémoire pour toujours, et sera appelé
pour des clients partis depuis longtemps. Node affiche `MaxListenersExceededWarning` au-delà de 10 :
c'est presque toujours une fuite, pas une limite à augmenter.
:::

### À vous

`src/events/bus.ts` (fourni) déclare `EventBus` et l'événement `match:recorded`.

- Dans `buildApp`, créez **un** `EventBus` et exposez-le : `app.decorate('bus', bus)` (accessible ensuite via `app.bus`).
- Après chaque `POST /matches` réussi, émettez `match:recorded` avec le `MatchRecord` enregistré (une seule fois par match).

## 2. Le ready check — `src/realtime/ready-check.ts` (20 min)

Quand Arena trouve un match, chaque joueur doit cliquer sur « Accepter » dans les 10 secondes.

```ts
const rc = createReadyCheck(['alice', 'bob'], 10_000);
rc.on('ready', () => démarrerLeMatch());
rc.on('failed', (r) => pénaliser(r.declined, r.timedOut));
rc.accept('alice');
rc.decline('bob');      // → failed immédiatement
const résultat = await rc.result;
```

### Règles (toutes vérifiées)

- tous acceptent → événement `ready`, résultat `{ status: 'ready' }` ;
- un refus → **échec immédiat** : `failed`, `{ status: 'failed', declined: [id], timedOut: [] }` ;
- délai écoulé → `failed` avec `timedOut` = ceux qui n'ont pas accepté (dans l'ordre de `participants`), `declined: []` ;
- `cancel()` → `{ status: 'cancelled' }` ;
- l'événement final est émis **une seule fois** (son payload est le résultat) et `result` (une promesse qui ne rejette jamais) est résolue avec la même valeur ;
- après la fin, **tout appel est ignoré** ; accepter deux fois compte une fois ; un id inconnu est ignoré ;
- le timer est **supprimé** dès que le ready check est terminé.

::: tip Conception
Une classe qui `extends EventEmitter`, un `Set` des acceptations, un drapeau « terminé », et **une seule**
méthode privée `finish(résultat)` qui fait tout : drapeau, `clearTimeout`, `resolve`, `emit`.
:::

### Tester avec une horloge simulée

```ts
import { mock } from 'node:test';

mock.timers.enable({ apis: ['setTimeout', 'Date'] });
const rc = createReadyCheck(['a', 'b'], 10_000);
mock.timers.tick(9_999);   // rien ne doit se passer
mock.timers.tick(1);       // le timer se déclenche, sans attendre 10 vraies secondes
mock.timers.reset();
```

Ajoutez au moins un test de ce type dans `test/`.

## 3. Salons WebSocket (20 min)

### Les salons, sans réseau — `src/realtime/rooms.ts`

`RoomManager` ne connaît pas WebSocket : un client est juste `{ id, send(data: string) }`.

- `join(roomId, client)`, `leave(roomId, clientId)` (un salon vide est supprimé) ;
- `broadcast(roomId, message, exceptId?)` : `JSON.stringify` **une fois**, puis `send` à chaque client sauf `exceptId` ;
- `size(roomId)` : nombre de clients (0 si le salon n'existe pas).

### La route — `@fastify/websocket`

```ts
import websocket from '@fastify/websocket';

app.register(websocket);
app.register(async (app) => {
  app.get('/ws/echo', { websocket: true }, (socket, request) => {
    socket.on('message', (data) => socket.send(`écho : ${data.toString()}`));
    socket.on('close', () => { /* nettoyage */ });
  });
});
```

Côté client (navigateur ou Node 24) : `const ws = new WebSocket('ws://localhost:3000/ws/echo')`.

### À vous

Route WebSocket **`GET /ws/chat/:room?name=<nom>`** (protocole JSON, un objet par message) :

| Sens | Message | Quand |
|---|---|---|
| serveur → tout le salon (y compris le nouveau) | `{ "type": "joined", "name": "alice" }` | à la connexion |
| client → serveur | `{ "type": "say", "text": "salut" }` | |
| serveur → tout le salon (y compris l'émetteur) | `{ "type": "message", "from": "alice", "text": "salut", "at": "<date ISO>" }` | |
| serveur → **émetteur seulement** | `{ "type": "error", "code": "VALIDATION", "message": "…" }` | JSON invalide, type inconnu, `text` absent ou vide |
| serveur → le reste du salon | `{ "type": "left", "name": "alice" }` | à la déconnexion |

Un message ne doit jamais sortir de son salon.

::: warning Piège : JSON.parse
`JSON.parse('pas du json')` **lève une exception**. Dans un listener `message`, une exception non
capturée peut faire tomber tout le serveur. Toujours `try/catch`.
:::

## 4. Classement en direct avec SSE (15 min)

Server-Sent Events : une réponse HTTP qui ne se termine pas, dans laquelle le serveur écrit des événements texte.

```
event: leaderboard
data: [{"rank":1,"name":"neo","elo":1216}]

: ping
```

Un événement = des lignes `event:` / `data:` terminées par une **ligne vide**. Une ligne qui commence par `:` est un
commentaire (utile comme *heartbeat* pour que les proxys ne coupent pas la connexion). Côté navigateur :
`new EventSource('/events/leaderboard').addEventListener('leaderboard', …)`.

**SSE ou WebSocket ?** SSE suffit quand seul le serveur parle (classement, tableau de bord) : c'est du HTTP
simple, avec reconnexion automatique côté navigateur. WebSocket est nécessaire quand le client envoie aussi des
messages (file d'attente, acceptation d'un match).

### À vous

`openSse(reply, { heartbeatMs? })` (`src/realtime/sse.ts`) :

- `reply.hijack()` pour que Fastify ne termine pas la réponse, puis écriture directe dans `reply.raw` ;
- en-têtes `content-type: text/event-stream` et `cache-control: no-cache` ;
- un commentaire `: ping` toutes les `heartbeatMs` ms (15 000 par défaut) ;
- renvoie `{ send(event, data), close(), onClose(cb) }` : `send` écrit `event:`/`data:` (data en JSON),
  `onClose` est appelé quand la connexion se ferme (`reply.raw.on('close', …)`), et le timer du heartbeat est supprimé.

Route **`GET /events/leaderboard`** : envoie l'événement `leaderboard` (data = le **top 10**, tableau de
`LeaderboardEntry`) dès la connexion, puis à chaque `match:recorded` du bus.

::: danger Le listener doit être retiré
Chaque client SSE ajoute un listener `match:recorded`. À la déconnexion, retirez-le (`app.bus.off`) dans
`onClose`. `verify` compte les listeners avant, pendant et après.
:::

## Vérifier

```bash
pnpm verify td4
pnpm test && pnpm typecheck && pnpm lint
```

Pour tester à la main : `pnpm dev`, puis dans deux consoles de navigateur
`ws = new WebSocket('ws://localhost:3000/ws/chat/test?name=moi'); ws.onmessage = (e) => console.log(e.data)`,
et `curl -N localhost:3000/events/leaderboard`.

## Brique réutilisée dans le TP

Le ready check (cœur du cycle de vie d'un match dans le moteur de matchmaking), le `RoomManager` / la
gestion des connexions WebSocket, et `openSse` pour le classement live et le tableau de bord de la file (TP3–TP4 d'Arena).

## Pour aller plus loin (travail personnel)

- Ajoutez une option `signal?: AbortSignal` à `createReadyCheck` (annulation = `cancel()`).
- Envoyez au client SSE un `id:` par événement et gérez l'en-tête `Last-Event-ID` à la reconnexion.
- Limitez le chat à 5 messages par seconde et par client.
- Que se passe-t-il si un client WebSocket ne lit plus ses messages ? Regardez `socket.bufferedAmount`.
