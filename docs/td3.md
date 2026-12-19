# TD3 — Persistance & tests

**Durée : 1h30**

## Objectifs

- Utiliser **SQLite** avec le module natif `node:sqlite` (aucune dépendance, aucun ORM).
- Faire évoluer un schéma avec des **migrations** versionnées.
- Garantir la cohérence avec une **transaction** : un match et les deux Elo sont enregistrés d'un bloc.
- Remplacer le repository en mémoire **sans toucher** aux services ni aux routes.
- Écrire **vos propres tests** avec `node:test` : unitaires et d'intégration (`app.inject`).

## 1. `node:sqlite` en 5 minutes

```ts
import { DatabaseSync } from 'node:sqlite';

const db = new DatabaseSync(':memory:');          // ou un chemin de fichier
db.exec('CREATE TABLE notes (id TEXT PRIMARY KEY, title TEXT NOT NULL)');

const insert = db.prepare('INSERT INTO notes (id, title) VALUES (?, ?)');
insert.run('n1', 'Acheter du pain');               // paramètres liés : jamais de concaténation (injection SQL !)

const row = db.prepare('SELECT * FROM notes WHERE id = ?').get('n1');   // un objet ou undefined
const rows = db.prepare('SELECT * FROM notes').all();                   // un tableau
for (const r of db.prepare('SELECT * FROM notes').iterate()) { /* une ligne à la fois (TD5) */ }
```

L'API est **synchrone** : chaque appel bloque la boucle le temps de la requête (quelques microsecondes en
local). C'est un choix assumé pour SQLite ; c'est aussi ce qui rendra la transaction simple à écrire.

## 2. Ouverture et migrations — `src/db/database.ts` (20 min)

Une migration est un fichier SQL numéroté, appliqué **une seule fois** et dans l'ordre :

```
migrations/
  001_init.sql     ← ce TD
  002_auth.sql     ← TD6
```

Pour savoir ce qui a déjà été appliqué, on tient une table de suivi :

```sql
CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT);
```

### À vous

- `openDatabase(path: string): DatabaseSync` ouvre la base (`':memory:'` ou un fichier ; créez le dossier
  parent au besoin) et exécute `PRAGMA foreign_keys = ON` (désactivé par défaut dans SQLite ; `node:sqlite` l'active déjà, mais on l'écrit pour que ce soit explicite).
- `migrate(db): string[]` :
  - crée `schema_migrations(version TEXT PRIMARY KEY, applied_at TEXT)` si besoin ;
  - lit le dossier `migrations/` (la constante `MIGRATIONS_DIR` est fournie), garde les fichiers `NNN_nom.sql`, les **trie** ;
  - applique chaque fichier pas encore enregistré (`version` = nom sans `.sql`, ex. `001_init`) et l'enregistre ;
  - renvoie les versions appliquées **par cet appel** (`[]` si tout était à jour).
- `migrations/001_init.sql` :
  - `players(id, name, elo, created_at)` : `id` clé primaire, `name` **UNIQUE**, `elo` entier (1200 par défaut),
    `created_at` date ISO (une valeur par défaut est bienvenue) ;
  - `matches(id, player_a_id, player_b_id, score_a, played_at, elo_before_a, elo_before_b, elo_after_a, elo_after_b)`
    avec des clés étrangères vers `players`.

::: warning Piège : modifier une migration déjà appliquée
Une fois `001_init.sql` appliquée sur une base, la modifier ne sert à rien : elle ne sera pas rejouée.
On écrit une **nouvelle** migration. (Pendant le TD, supprimez simplement `data/td.db` si besoin.)
:::

::: tip Astuce
Appliquez chaque migration dans une transaction avec son `INSERT INTO schema_migrations` : une migration
à moitié appliquée est le pire scénario.
:::

## 3. Le repository SQLite (15 min)

### À vous

`SqlitePlayerRepository` (`src/repositories/sqlite-player-repository.ts`) implémente **la même interface**
`PlayerRepository` que celui du TD2, avec les mêmes règles (Elo décroissant puis nom croissant, rang global,
`null` si absent). `verify` lui fait passer **exactement les mêmes tests** qu'au repository en mémoire.

Puis branchez-le dans `buildApp` :

- `buildApp({ db })` utilise la base fournie ;
- `buildApp()` sans `db` ouvre une base `':memory:'` **migrée** (et la ferme à `app.close()` avec un hook `onClose`).

Les services et les routes ne changent pas : c'est tout l'intérêt des couches.

## 4. Enregistrer un match en transaction (20 min)

Enregistrer un match, c'est **trois écritures** : insérer le match, mettre à jour l'Elo de A, puis celui de B.
Si le serveur plante entre deux, la base devient incohérente (A a gagné des points, B n'en a pas perdu,
le match n'existe pas). Une **transaction** rend le tout atomique : tout ou rien.

```ts
db.exec('BEGIN');
try {
  // … plusieurs écritures …
  db.exec('COMMIT');
} catch (err) {
  db.exec('ROLLBACK');
  throw err;
}
```

::: danger Pas d'`await` entre BEGIN et COMMIT
Avec une seule connexion partagée par toutes les requêtes, un `await` au milieu de la transaction
laisse une autre requête exécuter ses propres écritures… **dans votre transaction**. Avec `DatabaseSync`,
tout est synchrone : écrivez la transaction d'un seul bloc, sans `await`.
:::

### À vous

`SqliteMatchRepository` (`src/repositories/match-repository.ts`) :

- `recordMatch({ playerAId, playerBId, scoreA, playedAt? }): Promise<MatchRecord>`, **en une transaction** :
  lire les deux Elo, `computeElo` (TD1), insérer le match (avec les Elo avant/après), mettre à jour les deux joueurs.
  - joueur inconnu → `NotFoundError` ; `playerAId === playerBId` → `ValidationError` ;
  - `playedAt` par défaut : `new Date().toISOString()` ; `id` : `crypto.randomUUID()`.
- `listByPlayer(playerId): Promise<MatchRecord[]>` : les matchs où le joueur est A **ou** B, du plus récent au plus ancien.

Pensez à convertir les colonnes `snake_case` en propriétés `camelCase` du `MatchRecord`.

Nouvelles routes :

| Route | Réponse |
|---|---|
| `POST /matches` `{ playerAId, playerBId, scoreA }` | `201 { match: MatchRecord, playerA: Player, playerB: Player }` (joueurs relus après mise à jour) ; `404 NOT_FOUND` si un joueur est inconnu ; `400 VALIDATION` si A = B ou si `scoreA ∉ {0, 0.5, 1}` |
| `GET /players/:id/matches` | `200 MatchRecord[]` ; `404 NOT_FOUND` si le joueur est inconnu |

::: tip Comment verify teste l'atomicité
Il installe un *trigger* SQLite qui fait échouer la mise à jour d'un des deux joueurs, appelle
`recordMatch`, puis vérifie que l'autre joueur n'a pas bougé, qu'aucun match n'a été inséré, et qu'un nouvel
enregistrement fonctionne ensuite (la transaction a bien été terminée par un `ROLLBACK`).
:::

## 5. Vos tests avec `node:test` (20 min)

```ts
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

describe('panier', () => {
  let panier: string[];
  beforeEach(() => { panier = []; });   // état neuf pour chaque test : tests isolés

  it('ajoute un article', () => {
    panier.push('pomme');
    assert.deepEqual(panier, ['pomme']);
  });

  it('rejette une promesse', async () => {
    await assert.rejects(Promise.reject(new Error('non')), /non/);
  });
});
```

- **Test unitaire** : une fonction pure (`computeElo`), un repository sur une base `':memory:'` neuve.
- **Test d'intégration** HTTP sans réseau : `const res = await app.inject({ method: 'POST', url: '/players', payload: { name: 'neo' } })`
  puis `res.statusCode`, `res.json()`. Fermez l'app après chaque test (`afterEach(() => app.close())`).
- **Temps simulé** : `mock.timers.enable({ apis: ['setTimeout', 'Date'] })` puis `mock.timers.tick(ms)` (et `mock.timers.reset()` à la fin).

### À vous

Écrivez **au moins 5 tests** dans `test/*.test.ts` (vous pouvez remplacer `test/example.test.ts`), par exemple :
`computeElo` (cas simple, conservation de la somme), le repository SQLite, l'atomicité de `recordMatch`
(avec un trigger, comme verify), une route en `app.inject`, `withTimeout` avec `mock.timers`.

```bash
pnpm test
```

::: warning Isolation
Chaque test doit pouvoir tourner seul et dans n'importe quel ordre : une base `':memory:'` **par test**,
jamais la base de développement `data/td.db`.
:::

## Vérifier

```bash
pnpm verify td3
pnpm test && pnpm typecheck && pnpm lint
```

`verify` lance aussi `pnpm test` : il faut au moins 5 tests, tous verts.

## Brique réutilisée dans le TP

Le repository SQLite, `openDatabase` / `migrate`, l'enregistrement d'un match **en transaction** (étendu en
TP au 2v2 et à l'historique d'Elo) et votre harnais de tests (TP3 d'Arena).

## Pour aller plus loin (travail personnel)

- Migration `003_elo_history.sql` : une table qui garde chaque variation d'Elo ; route `GET /players/:id/elo-history`.
- Mesurez l'insertion de 10 000 joueurs dans une base **fichier** avec et sans transaction englobante. Expliquez l'écart.
- Activez le mode WAL (`PRAGMA journal_mode = WAL`) : qu'est-ce que cela change ?
