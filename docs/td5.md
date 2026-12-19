# TD5 — Streams & workers

**Durée : 1h30**, dont 15 minutes pour le questionnaire Q2 (10 min, individuel et sans aide, sur le TD4, avec des rappels) et sa correction collective.

## Objectifs

- Traiter un gros fichier **sans le charger en mémoire** : streams, `pipeline`, `Transform`, backpressure.
- Importer un historique de matchs en base **par lots**, en transaction.
- Exporter le classement en CSV **en stream** vers la réponse HTTP.
- Déporter un calcul lourd dans un **worker thread** et mesurer l'effet sur la boucle d'événements.

## 0. Préparer les données

```bash
pnpm generate:csv --lines 100000 --players 500 --out data/matches.csv
```

Format (en-tête **obligatoire**, `playedAt` peut être vide) :

```
playerA,playerB,scoreA,playedAt
joueur_017,joueur_342,1,2025-01-01T00:00:00.000Z
joueur_120,joueur_009,0.5,2025-01-01T00:05:15.000Z
```

Le générateur glisse volontairement quelques lignes invalides.

## 1. Les streams en bref (10 min)

`readFile` charge tout le fichier en mémoire : avec 500 000 lignes (≈ 30 Mo), cela passe encore ; avec 5 Go, non.
Un **stream** traite les données morceau par morceau (*chunks* de 64 Ko par défaut).

```ts
import { createReadStream, createWriteStream } from 'node:fs';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const majuscules = new Transform({
  transform(chunk, _encoding, callback) {
    callback(null, chunk.toString().toUpperCase()); // pousse le résultat, signale qu'on est prêt pour la suite
  },
});

await pipeline(createReadStream('in.txt'), majuscules, createWriteStream('out.txt'));
```

- **`pipeline`** relie les streams, propage les erreurs et ferme tout proprement (contrairement à `.pipe()`).
- **Backpressure** : si l'écriture est plus lente que la lecture, `pipeline` met la lecture en pause.
  Vous en profitez tant que vous appelez `callback` **quand** vous avez fini de traiter le chunk.
- Un Transform en **objectMode** peut produire des objets au lieu d'octets : `new Transform({ readableObjectMode: true, … })`
  puis `this.push(objet)`.
- `flush(callback)` est appelée à la fin de l'entrée : c'est là qu'on traite ce qui reste en tampon.

::: warning Piège : les lignes coupées
Un chunk se termine n'importe où : au milieu d'une ligne, voire au milieu d'un caractère UTF-8 de deux octets
(`é`). Gardez la dernière ligne incomplète dans un tampon pour le chunk suivant, et décodez avec un
`StringDecoder` (`node:string_decoder`) plutôt qu'avec `chunk.toString()`.
:::

## 2. Le parseur CSV — `src/csv/parse-matches.ts` (15 min)

### À vous

`createMatchCsvParser(): Transform` :

- entrée : chunks de texte ou `Buffer`, coupés n'importe où ;
- sortie (objectMode) : un `MatchInput` par ligne valide, avec `scoreA` **numérique** (`0`, `0.5` ou `1`) et
  `playedAt` seulement s'il est renseigné ;
- la 1re ligne doit être l'en-tête `playerA,playerB,scoreA,playedAt`, sinon le stream échoue (erreur passée au callback) ;
- lignes vides ignorées ; fins de ligne `\n` ou `\r\n` ;
- ligne invalide (pas 4 champs, nom vide, même joueur des deux côtés, score hors {0, 0.5, 1}, date illisible) :
  le parseur émet un événement **`invalid`** avec `{ line, reason }` et **ignore** la ligne. `line` est le numéro
  de ligne dans le fichier, **l'en-tête étant la ligne 1** (les lignes vides comptent).

::: tip Émettre un événement depuis un Transform
Un Transform est un `EventEmitter` : `this.emit('invalid', { line, reason })`, à condition d'utiliser une
fonction classique (`transform(chunk, enc, cb) { … }`) et non une fonction fléchée pour garder `this`.
:::

## 3. Import en base, par lots — `src/csv/import-matches.ts` (20 min)

### À vous

`importMatchesCsv(filePath, db, { batchSize = 1000 }): Promise<{ imported, invalid, players }>` :

- `pipeline(createReadStream(filePath), createMatchCsvParser(), <un Writable en objectMode>)` ;
- les joueurs inconnus sont créés (Elo 1200) ; ceux déjà en base gardent leur Elo de départ ;
- l'Elo est recalculé **au fil de l'eau** avec `computeElo`, dans l'ordre du fichier : à la fin, l'Elo de chaque
  joueur en base est **exactement** celui que donnerait `replay()` du TD1 sur les mêmes matchs ;
- chaque match est inséré dans `matches` (avec ses Elo avant/après) ;
- les écritures sont regroupées **par lots de `batchSize`**, chaque lot dans **une transaction** ; n'oubliez pas le dernier lot, incomplet (méthode `final` du Writable) ;
- résultat : `imported` = matchs insérés, `invalid` = lignes rejetées par le parseur, `players` = joueurs **créés** par l'import.

::: tip Pourquoi par lots ?
Sans transaction, SQLite écrit chaque `INSERT` sur le disque (fsync) : comptez quelques millisecondes **par ligne**.
Une transaction par lot de 1000 divise ce coût par 1000. `verify` importe 20 000 lignes dans une base fichier
et exige moins de 10 s.
:::

::: tip Garder les Elo en mémoire
Relire l'Elo de chaque joueur en base à chaque ligne serait lent. Une `Map` nom → `{ id, elo }`, initialisée avec les
joueurs existants, suffit ; on écrit les nouveaux Elo en base à chaque lot.
:::

Essayez sur le gros fichier et observez la mémoire :

```ts
console.log(process.memoryUsage().heapUsed / 1e6, 'Mo');
```

## 4. Export CSV en stream — `src/csv/export-leaderboard.ts` (10 min)

`Readable.from(itérable)` transforme un générateur en stream ; il ne demande l'élément suivant que si le
consommateur suit (backpressure gratuite) :

```ts
function* compter() { for (let i = 1; i <= 3; i++) yield `${i}\n`; }
Readable.from(compter()).pipe(process.stdout);
```

### À vous

- `leaderboardCsvStream(db): Readable` produit `rank,name,elo` puis une ligne par joueur (Elo décroissant, nom croissant),
  en lisant la base **ligne à ligne** avec `stmt.iterate()` (pas `.all()`).
- Route **`GET /leaderboard.csv`** : `content-type: text/csv`, corps = ce stream (`reply.type(…).send(stream)` :
  Fastify sait envoyer un stream).

## 5. Worker threads — `src/workers/` (15 min)

La boucle d'événements est **unique** : un calcul de 2 secondes bloque **toutes** les requêtes pendant 2 secondes.
Un *worker thread* exécute du JavaScript sur un autre thread, avec sa propre boucle ; on communique par messages.

```ts
// main.ts
import { Worker } from 'node:worker_threads';
const worker = new Worker(new URL('./calcul.worker.ts', import.meta.url), { workerData: { n: 42 } });
worker.once('message', (résultat) => console.log(résultat));
worker.once('error', (err) => console.error(err));

// calcul.worker.ts
import { parentPort, workerData } from 'node:worker_threads';
parentPort?.postMessage(workerData.n * 2);
```

Les données sont **copiées** entre threads (structured clone) : pas de mémoire partagée par défaut, donc pas de
race condition… mais un coût de copie.

### À vous

- `pairClosest(players: { id, elo }[]): [string, string][]` (`src/workers/pairing.ts`), **volontairement en O(n²)** :
  on parcourt le tableau dans l'ordre (le premier est celui qui attend depuis le plus longtemps) ; chaque joueur
  pas encore apparié est apparié avec le joueur non apparié **le plus proche en Elo** (égalité : le premier dans le
  tableau). Le premier élément de chaque paire est le joueur le plus ancien. Nombre impair : le dernier reste seul.
- `src/workers/pairing.worker.ts` : lit `workerData`, appelle `pairClosest`, renvoie le résultat avec `parentPort.postMessage`.
- `pairClosestInWorker(players): Promise<[string, string][]>` (`src/workers/run-in-worker.ts`) lance le worker
  (`new Worker(new URL('./pairing.worker.ts', import.meta.url), { workerData: players })`) et résout avec son
  résultat ; **rejette** si le worker plante (`error`, ou `exit` sans résultat).

### Mesurer

Lancez un `setInterval(…, 10)` qui mesure l'écart réel entre deux ticks, puis appelez `pairClosest` sur
15 000 joueurs **directement**, puis **dans le worker**. Notez le plus long blocage dans les deux cas.

::: details À quoi s'attendre
En direct : un blocage de plusieurs centaines de millisecondes (aucune requête servie pendant ce temps).
Dans le worker : la boucle continue de tourner (écart ≈ 10 ms) ; seul le temps de copie des données reste sur le thread principal.
`verify` vérifie justement qu'un `setInterval` de 10 ms continue de tourner pendant `pairClosestInWorker` sur 15 000 joueurs.
:::

::: tip `async` ne rend pas un calcul non bloquant
Mettre `pairClosest` dans une fonction `async` ne change **rien** : le calcul s'exécute toujours sur le thread principal.
`async` aide à *attendre* (I/O), pas à *calculer*.
:::

## Vérifier

```bash
pnpm verify td5
pnpm test && pnpm typecheck && pnpm lint
```

## Brique réutilisée dans le TP

L'import en stream (TP5 : initialiser une saison à partir de 500 000 matchs, `POST /admin/import` lu en stream),
l'export CSV du classement, et l'exécution de l'appariement dans un worker quand la file dépasse quelques centaines
de joueurs.

## Pour aller plus loin (travail personnel)

- Gérez le caractère multi-octets coupé entre deux chunks et ajoutez-en un test.
- Ajoutez une route `POST /admin/import` qui lit le corps de la requête **en stream** (`request.raw`) au lieu d'un fichier.
- Créez un *pool* de 4 workers réutilisables au lieu d'un worker par appel ; mesurez le gain.
- Écrivez un appariement en O(n log n) (tri par Elo) et comparez les résultats et les temps.
