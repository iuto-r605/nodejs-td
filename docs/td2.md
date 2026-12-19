# TD2 — API HTTP

**Durée : 1h30**

## Objectifs

- Comprendre ce que fait un framework HTTP en écrivant d'abord un serveur **sans** framework (`node:http`).
- Construire une API REST avec **Fastify** : routes, validation par **schémas JSON (TypeBox)**, gestion d'erreurs.
- Séparer le code en **couches** : routes → services (métier) → repositories (données).
- Paginer une liste (le classement).

## 1. Échauffement : `node:http` sans framework (10 min)

Un serveur Node minimal :

```ts
import { createServer } from 'node:http';

const server = createServer((req, res) => {
  // req.method, req.url, req.headers…
  res.writeHead(200, { 'content-type': 'text/plain' });
  res.end('bonjour');
});
server.listen(3000);
```

Tout se fait à la main : router selon `req.method` et `req.url`, sérialiser le JSON, choisir le code de statut,
lire et parser le corps de la requête (un *stream* !)…

### À vous

Dans `src/http-vanilla.ts`, `createVanillaServer(): Server` crée (sans appeler `listen`) un serveur qui répond :

- `GET /health` → **200**, en-tête `content-type: application/json`, corps `{"status":"ok"}` ;
- toute autre requête → **404**, en JSON aussi (par exemple `{"error":{"code":"NOT_FOUND","message":"…"}}`).

Essayez-le dans un petit script ou dans le REPL, puis passons à Fastify.

## 2. Architecture en couches (10 min)

```
HTTP ──▶ routes (Fastify) ──▶ services (règles métier) ──▶ repositories (stockage)
          valide l'entrée         lève des erreurs métier      Map en mémoire (TD2)
          choisit le statut       ne connaît pas HTTP          SQLite (TD3)
```

- Le **repository** cache *où* sont les données. Son contrat est l'interface fournie
  `PlayerRepository` (`src/repositories/player-repository.ts`). Au TD3 vous écrirez une 2e implémentation
  (SQLite) **sans toucher** aux services ni aux routes.
- Le **service** porte les règles (un nom est unique, un nom fait 2 à 20 caractères…). Il lève des erreurs
  métier (`src/errors.ts`, fourni) : `ValidationError`, `ConflictError`, `NotFoundError`.
- La **route** traduit HTTP ↔ service. Le gestionnaire d'erreurs de Fastify traduit les erreurs métier en
  codes HTTP.

On assemble les couches « à la main » dans `buildApp` (injection de dépendances sans framework) :

```ts
const repo = new InMemoryPlayerRepository();
const players = new PlayerService(repo);
app.register(playerRoutes, { players }); // le plugin reçoit le service en option
```

## 3. Le repository en mémoire (15 min)

### À vous

Complétez `InMemoryPlayerRepository` (`src/repositories/in-memory-player-repository.ts`) :

| Méthode | Comportement attendu |
|---|---|
| `create(name, elo = 1200)` | crée un joueur avec `id = crypto.randomUUID()` et le renvoie |
| `findById(id)` / `findByName(name)` | le joueur, ou `null` (pas `undefined`, pas d'exception) |
| `updateElo(id, elo)` | modifie l'Elo |
| `leaderboard(page, pageSize)` | `Page<LeaderboardEntry>` : `items` triés par **Elo décroissant puis nom croissant**, `rank` **global** (la page 2 de taille 10 commence au rang 11), `total` = nombre total de joueurs |

Les méthodes sont `async` même si une `Map` est synchrone : l'interface doit aussi convenir à une base de données.

::: tip Pagination
Décalage = `(page - 1) * pageSize`, puis `slice(offset, offset + pageSize)`.
:::

::: warning Piège : fuite de référence
Si `findById` renvoie l'objet stocké dans la `Map`, l'appelant peut le modifier sans passer par
`updateElo`. Renvoyez une copie (`{ ...player }`).
:::

## 4. Le service (10 min)

### À vous

`PlayerService` (`src/services/player-service.ts`) :

- `register(name)` : nom de **2 à 20 caractères** parmi `[a-zA-Z0-9_-]`, sinon `ValidationError` ;
  nom déjà pris : `ConflictError` ; sinon crée le joueur (Elo 1200).
- `getById(id)` : le joueur, ou `NotFoundError`.
- `leaderboard(page = 1, pageSize = 20)` : délègue au repository (`ValidationError` si `pageSize > 100`).

## 5. L'API Fastify (35 min)

### Un exemple générique

```ts
import Fastify from 'fastify';
import { Type } from '@sinclair/typebox';
import type { Static } from '@sinclair/typebox';

const Body = Type.Object({ title: Type.String({ minLength: 1, maxLength: 50 }) });
type Body = Static<typeof Body>; // le type TypeScript déduit du schéma

const app = Fastify();
app.post<{ Body: Body }>('/notes', { schema: { body: Body } }, async (request, reply) => {
  // ici request.body est déjà validé : sinon Fastify a levé une erreur de validation (400)
  return reply.code(201).send({ id: 1, title: request.body.title });
});
```

- `schema.body`, `schema.params`, `schema.querystring` **valident** l'entrée ;
- `schema.response` (par code : `{ 200: Schema }`) **filtre et sérialise** la sortie : un champ absent du
  schéma n'est jamais envoyé (utile pour ne jamais divulguer un hash de mot de passe au TD6) ;
- dans une querystring, tout est texte : Fastify convertit `?page=2` en nombre si le schéma dit `Type.Integer()`,
  et applique les valeurs `default`.

Organisez vos routes en **plugins** :

```ts
export async function noteRoutes(app: FastifyInstance, opts: { notes: NoteService }) {
  app.get('/notes/:id', async (request) => opts.notes.get((request.params as { id: string }).id));
}
// dans buildApp : app.register(noteRoutes, { notes });
```

### Le format d'erreur unique

Toutes les erreurs de l'API ont **le même format** :

```json
{ "error": { "code": "NOT_FOUND", "message": "Joueur 42 introuvable" } }
```

Codes : `NOT_FOUND`, `VALIDATION`, `CONFLICT`, `UNAUTHORIZED`, `FORBIDDEN`, `RATE_LIMITED`, `INTERNAL`.
Un seul endroit s'en charge : `app.setErrorHandler((error, request, reply) => { … })`.

- une erreur métier (`AppError` et ses sous-classes) a déjà `statusCode` et `code` ;
- une erreur de validation Fastify a une propriété `error.validation` → 400 `VALIDATION` ;
- le reste → 500 `INTERNAL` (sans divulguer le message interne au client, mais en le journalisant).

Les routes inconnues passent par `app.setNotFoundHandler(…)` → 404 `NOT_FOUND`.

### À vous

Dans `src/app.ts`, `buildApp(options?)` **construit** l'application **sans appeler `listen`** et la renvoie
(les tests utilisent `app.inject(…)`, qui simule une requête sans réseau). Elle doit fournir :

| Route | Réponse |
|---|---|
| `GET /health` | `200 {"status":"ok"}` |
| `POST /players` `{ "name": "neo" }` | `201` + le `Player` créé (`{ id, name, elo: 1200 }`, rien d'autre) ; `400 VALIDATION` si le nom est invalide ou absent ; `409 CONFLICT` si le nom est pris |
| `GET /players/:id` | `200` + `Player`, ou `404 NOT_FOUND` |
| `GET /leaderboard?page=1&pageSize=20` | `200` + `Page<LeaderboardEntry>` (`{ items, page, pageSize, total }`) ; `page ≥ 1` (défaut 1), `1 ≤ pageSize ≤ 100` (défaut 20), sinon `400 VALIDATION` |

Suggestion d'organisation (libre) : `src/schemas.ts` pour les schémas TypeBox, `src/routes/players.ts`
pour le plugin de routes, `src/error-handler.ts` pour le gestionnaire d'erreurs.

`src/server.ts` (fourni) appelle `buildApp` puis `listen` : lancez `pnpm dev` et testez avec `curl`,
l'extension REST Client ou un navigateur :

```bash
curl -X POST localhost:3000/players -H "content-type: application/json" -d "{\"name\":\"neo\"}"
curl "localhost:3000/leaderboard?page=1&pageSize=5"
```

::: warning Piège : `async` et `reply.send`
Dans un handler `async`, soit vous **renvoyez** la valeur (`return player`), soit vous faites
`return reply.code(201).send(player)`. Ne mélangez pas `reply.send(…)` sans `return` avec un `return` d'une autre valeur.
:::

## Vérifier

```bash
pnpm verify td2      # rejoue aussi le TD1
pnpm typecheck && pnpm lint
```

## Brique réutilisée dans le TP

Le squelette `buildApp` + plugins de routes + `setErrorHandler`, l'interface `PlayerRepository` et son
implémentation en mémoire, et les routes `/players` et `/leaderboard` paginées (TP2 d'Arena, conformes à l'OpenAPI fourni).

## Pour aller plus loin (travail personnel)

- Ajoutez au serveur `node:http` une route `POST /echo` qui renvoie le corps JSON reçu : il faut lire le
  stream `req` jusqu'au bout (`for await (const chunk of req)`). Comparez avec Fastify.
- Ajoutez `?search=ne` à `GET /leaderboard` (filtre sur le début du nom).
- Ajoutez un en-tête `x-request-id` à chaque réponse avec un hook `onSend`.
