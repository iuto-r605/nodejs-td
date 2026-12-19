# TD6 — Sécurité & mise en prod

**Durée : 1h30**, dont 15 minutes pour le questionnaire Q3 (10 min, individuel et sans aide, sur le TD5, avec des rappels) et sa correction collective.

## Objectifs

- Stocker des mots de passe correctement : **scrypt** + sel, comparaison en temps constant.
- Comprendre un **JWT** en l'écrivant à la main, puis protéger des routes HTTP **et** une connexion WebSocket.
- Limiter le débit (**rate limiting**) d'une route sensible.
- Valider la **configuration** au démarrage, **arrêter proprement** le serveur, l'emballer dans une image **Docker**.

## 1. Mots de passe — `src/auth/password.ts` (10 min)

On ne stocke **jamais** un mot de passe, ni son simple hash SHA-256 (trop rapide : des milliards d'essais par seconde
sur GPU). On utilise une fonction **lente et salée** : scrypt (fournie par `node:crypto`).

- le **sel** (aléatoire, unique par utilisateur) empêche les tables précalculées et fait que deux mots de passe identiques
  donnent deux hash différents ;
- la comparaison se fait avec `timingSafeEqual` : une comparaison `===` s'arrête au premier octet différent,
  et le temps de réponse révèle combien d'octets sont justes.

```ts
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
const scryptAsync = promisify(scrypt);   // version asynchrone : le calcul tourne dans le pool de libuv
```

### À vous

- `hashPassword(pw): Promise<string>` → `scrypt$<sel en hex>$<hash en hex>` (sel de 16 octets).
- `verifyPassword(pw, stored): Promise<boolean>` → recalcule avec le même sel ; **jamais d'exception** :
  une valeur mal formée renvoie `false`.

::: warning Piège : `timingSafeEqual`
Elle **lève une exception** si les deux buffers n'ont pas la même longueur. Vérifiez la longueur avant.
:::

## 2. JWT écrit à la main — `src/auth/jwt.ts` (15 min)

Un JWT est une chaîne `header.payload.signature`, chaque partie en **base64url** :

```
header    = {"alg":"HS256","typ":"JWT"}
payload   = {"sub":"<id du joueur>","name":"neo","iat":1767225600,"exp":1767229200}
signature = HMAC-SHA256(secret, base64url(header) + "." + base64url(payload))
```

Le payload est **lisible par tous** (ce n'est pas du chiffrement) ; la signature garantit seulement qu'il n'a pas été modifié.
`iat` et `exp` sont en **secondes** depuis 1970.

```ts
Buffer.from(JSON.stringify(objet)).toString('base64url');
createHmac('sha256', secret).update(texte).digest();   // un Buffer
```

### À vous

- `signJwt(payload, secret, { expiresInSec }): string` ajoute `iat` et `exp` (utilisez `Date.now()`, que les tests simulent).
- `verifyJwt(token, secret): Record<string, unknown>` renvoie le payload, ou lève **`InvalidTokenError`** (classe fournie)
  si : format incorrect (pas 3 parties, JSON illisible), `alg` ≠ `HS256` (attaque classique `alg: none`),
  signature fausse (comparée avec `timingSafeEqual`), jeton expiré (`exp` ≤ maintenant).

`verify` vérifie aussi que votre `verifyJwt` accepte un jeton produit par une bibliothèque standard.

::: tip En production
On n'écrit pas son JWT soi-même : on utilise une bibliothèque éprouvée (`jose`, `@fastify/jwt`). L'exercice sert à
comprendre ce qu'elles vérifient pour vous.
:::

## 3. Inscription, connexion, routes protégées (25 min)

### Migration

`migrations/002_auth.sql` ajoute la colonne `password_hash` (TEXT, NULL autorisé) à `players`.
(Si votre base de dev `data/td.db` a déjà enregistré un `002_auth` vide, supprimez-la.)

### Le mode « sans authentification »

`buildApp()` **sans** option `auth` garde le comportement des TD précédents (les vérifications des TD2 à TD5 doivent
rester vertes) et le signale par `app.log.warn(…)`. Avec `buildApp({ auth: { jwtSecret } })`, l'authentification est active.

### À vous (quand `auth` est fourni)

| Route | Comportement |
|---|---|
| `POST /auth/register` `{ name, password }` | nom : mêmes règles qu'au TD2 ; `password` ≥ 8 caractères → `201 { player, token }` (le `player` ne contient **jamais** le hash) ; `409 CONFLICT` si le nom est pris ; `400 VALIDATION` |
| `POST /auth/login` `{ name, password }` | `200 { token }` ; `401 UNAUTHORIZED` si le nom est inconnu **ou** le mot de passe faux (même réponse dans les deux cas) ; **5 tentatives par minute et par IP**, puis `429 RATE_LIMITED` |
| `POST /matches` | exige `Authorization: Bearer <jeton>` valide, sinon `401 UNAUTHORIZED` |
| WebSocket `/ws/chat/:room?token=<jeton>` | jeton absent ou invalide : la connexion est **fermée avec le code `4401`** ; sinon le nom affiché est celui du jeton (`?name=` est ignoré) |

Le payload du jeton contient au minimum `sub` (id du joueur) et `name`.

```ts
// Un hook preHandler sur une route : exécuté avant le handler, il peut refuser la requête en levant une erreur.
app.post('/notes', { preHandler: [verifierJeton] }, async (request) => { … });
```

```ts
// Rate limit sur une seule route
import rateLimit from '@fastify/rate-limit';
app.register(rateLimit, { global: false });
app.post('/login', { config: { rateLimit: { max: 5, timeWindow: '1 minute' } } }, handler);
```

L'erreur de rate limit arrive dans votre `setErrorHandler` avec `statusCode: 429` : traduisez-la en `RATE_LIMITED`.

::: tip Le WebSocket ne peut pas envoyer d'en-tête
L'API `WebSocket` des navigateurs ne permet pas d'ajouter `Authorization` : on passe le jeton dans l'URL
(`?token=`) et on le vérifie **au handshake**, avant d'accepter le moindre message.
:::

::: warning Ne pas révéler les noms existants
« Utilisateur inconnu » vs « mot de passe incorrect » permet d'énumérer les comptes. Répondez pareil, et idéalement
dans le même temps (calculez un scrypt même quand le nom n'existe pas).
:::

## 4. Configuration, arrêt propre, Docker (25 min)

### Configuration — `src/config.ts`

`loadConfig(env = process.env): Config` lit et **valide** :

| Variable | Défaut | Règle |
|---|---|---|
| `PORT` | `3000` | entier entre 0 et 65535 |
| `DB_PATH` | `./data/td.db` | |
| `JWT_SECRET` | — | **obligatoire**, au moins 32 caractères |
| `LOG_LEVEL` | `info` | `fatal`, `error`, `warn`, `info`, `debug`, `trace` ou `silent` |

et renvoie `{ port, dbPath, jwtSecret, logLevel }`. En cas de problème, elle lève une `ConfigError` (fournie) qui liste
**tous** les problèmes d'un coup (pas seulement le premier : on ne veut pas corriger une variable à la fois en redéployant).

### `src/server.ts`

- charge la configuration ; si `ConfigError` : message sur stderr (sans stack trace) et **code de sortie 1** ;
- ouvre la base `dbPath`, appelle `buildApp({ db, auth: { jwtSecret }, logger: { level: logLevel } })` puis `listen` ;
- sur `SIGINT` / `SIGTERM` : `await app.close()`, ferme la base, puis `process.exit(0)`.

```bash
# PowerShell
$env:JWT_SECRET = "une-cle-de-dev-de-plus-de-32-caracteres"; pnpm dev
# bash
JWT_SECRET=une-cle-de-dev-de-plus-de-32-caracteres pnpm dev
```

### Arrêt propre

`app.close()` doit se terminer même quand des clients sont connectés :

- WebSocket : les clients sont fermés avec le code **1001** (« going away ») — option `preClose` de `@fastify/websocket` ;
- SSE : les flux sont terminés — gardez la liste des connexions ouvertes et fermez-les dans un hook **`preClose`**.

::: details Pourquoi `preClose` et pas `onClose` ?
Fastify appelle `server.close()` **après** les hooks `preClose` et **avant** les hooks `onClose`. Or `server.close()`
attend que toutes les connexions soient terminées : un flux SSE (qui ne se termine jamais tout seul) ferait attendre
`app.close()` indéfiniment. `onClose` sert à libérer ce qui ne dépend plus des requêtes (la base, par exemple).
:::

### Dockerfile

Écrivez un `Dockerfile` **multi-stage** et un `.dockerignore` à la racine :

- étape 1 (`FROM node:24-alpine AS deps`) : `corepack enable`, copie de `package.json`, `pnpm-lock.yaml`,
  `pnpm-workspace.yaml`, puis `pnpm install --prod --frozen-lockfile` ;
- étape 2 (`FROM node:24-alpine`) : copie de `node_modules` depuis l'étape 1, de `src/` et `migrations/` ;
  `USER node` ; `CMD ["node", "src/server.ts"]` (pas de compilation : Node exécute le TypeScript) ;
- `.dockerignore` : au minimum `node_modules`, `.git`, les bases `data/*.db`.

```bash
docker build -t nodejs-td .
docker run --rm -p 3000:3000 -e JWT_SECRET=une-cle-de-dev-de-plus-de-32-caracteres nodejs-td
```

::: tip Pourquoi multi-stage ?
L'image finale ne contient ni les outils de build ni les dépendances de développement (TypeScript, ESLint, VitePress…) :
elle est plus petite et expose moins de code vulnérable.
:::

## Vérifier

```bash
pnpm verify          # tous les TD
pnpm test && pnpm typecheck && pnpm lint
```

## Brique réutilisée dans le TP

Le hachage des mots de passe, `signJwt` / `verifyJwt`, le hook d'authentification HTTP **et** WebSocket (le JWT remplace le
`?playerId=` provisoire d'Arena), le rate limit, `loadConfig`, l'arrêt propre et le Dockerfile (TP6).

## Pour aller plus loin (travail personnel)

- Ajoutez un *refresh token* (longue durée, stocké en base et révocable) et une route `POST /auth/refresh`.
- Faites tourner l'image Docker avec un volume pour `data/` ; vérifiez que les données survivent à un redémarrage.
- Ajoutez un `HEALTHCHECK` au Dockerfile qui appelle `/health`.
- Lisez la documentation de `@fastify/helmet` et de `@fastify/cors` : quels en-têtes ajoutent-ils, et contre quoi protègent-ils ?
