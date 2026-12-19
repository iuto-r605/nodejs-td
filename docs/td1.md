# TD1 — Fondamentaux & async

**Durée : 1h30**

## Objectifs

- Prendre en main le projet : TypeScript exécuté par Node 24, ESM, pnpm, ESLint, `node --watch`.
- Comprendre **l'ordre d'exécution** de la boucle d'événements (event loop).
- Écrire des fonctions pures testables : le **calcul Elo**.
- Maîtriser les promesses : timers annulables, délai maximal, `fs/promises`.
- Écrire une petite **CLI** qui rejoue un historique de matchs.

## 0. Découverte du projet (10 min)

```bash
pnpm install
pnpm verify td1
```

Repérez dans `src/` les fichiers du TD1 : `elo.ts`, `async-utils.ts`, `replay.ts`, `cli/elo-replay.ts`.
Chaque fonction à écrire contient un `throw new Error('TODO(TD1): …')` : remplacez-le par votre code
**sans changer la signature** (nom, paramètres, type de retour).

Les types du domaine sont dans `src/domain/types.ts` (fourni, à ne pas modifier) :

```ts
export interface Player { id: string; name: string; elo: number }
export type Score = 0 | 0.5 | 1;                 // score du joueur A
export interface MatchInput { playerA: string; playerB: string; scoreA: Score; playedAt?: string }
export interface LeaderboardEntry { rank: number; id: string; name: string; elo: number }
```

::: tip Modules ESM et extensions
Le projet est en ESM (`"type": "module"`). Importez toujours avec l'extension `.ts` et utilisez
`import type` pour les types : `import type { Score } from './domain/types.ts';`
:::

## 1. La boucle d'événements — exercices papier (20 min)

Node exécute votre JavaScript sur **un seul thread**. Les opérations lentes (disque, réseau, timers)
sont confiées à libuv ; leurs callbacks sont mis en file d'attente et exécutés **quand la pile d'appels est vide**.

Ordre de priorité, à retenir :

1. le code synchrone en cours, jusqu'au bout ;
2. la file `process.nextTick` ;
3. les **microtâches** (callbacks de promesses : `.then`, la suite après un `await`) ;
4. puis les **macrotâches**, phase par phase : timers (`setTimeout`, `setInterval`), I/O, `setImmediate`…
   Après **chaque** macrotâche, on revide `nextTick` puis les microtâches.

Pour chaque extrait, **écrivez sur papier** l'ordre d'affichage avant de regarder la réponse.

### Exercice 1

```js
console.log('A');
setTimeout(() => console.log('B'), 0);
Promise.resolve().then(() => console.log('C'));
process.nextTick(() => console.log('D'));
console.log('E');
```

::: details Réponse
`A`, `E`, `D`, `C`, `B`.

`A` et `E` sont synchrones. Ensuite `nextTick` (`D`) passe avant les microtâches (`C`).
Le timer (`B`) est une macrotâche : il attend la fin de tout le reste, même avec un délai de 0.
:::

### Exercice 2

```js
async function chercherJoueur(nom) {
  console.log('1 ' + nom);
  await null;
  console.log('2 ' + nom);
}

console.log('début');
chercherJoueur('alice');
chercherJoueur('bob');
console.log('fin');
```

::: details Réponse
`début`, `1 alice`, `1 bob`, `fin`, `2 alice`, `2 bob`.

Une fonction `async` s'exécute **de façon synchrone jusqu'au premier `await`**. La suite est une
microtâche, exécutée une fois le code synchrone terminé.
:::

### Exercice 3

```js
setTimeout(() => {
  console.log('t1');
  Promise.resolve().then(() => console.log('p1'));
}, 0);
setTimeout(() => console.log('t2'), 0);
```

::: details Réponse
`t1`, `p1`, `t2` : les microtâches sont vidées **après chaque** callback de timer.
:::

### Exercice 4

```js
import { readFile } from 'node:fs';

readFile('data/matches.json', () => {
  setTimeout(() => console.log('timeout'), 0);
  setImmediate(() => console.log('immediate'));
});
```

Et si on place les deux lignes `setTimeout` / `setImmediate` directement dans le module (hors du `readFile`) ?

::: details Réponse
Dans le callback d'I/O : toujours `immediate` puis `timeout` (après la phase I/O vient la phase
« check » de `setImmediate`, les timers ne reviennent qu'au tour suivant).

Directement dans le module : l'ordre **n'est pas garanti**, il dépend du temps écoulé au démarrage.
Ne jamais écrire de code qui dépend de cet ordre.
:::

### Exercice 5 — concurrence sans threads

```js
let placesLibres = 1;

async function rejoindre(nom) {
  if (placesLibres > 0) {
    await enregistrerEnBase(nom); // I/O de quelques ms
    placesLibres--;
    console.log(nom + ' a la place');
  }
}

rejoindre('alice');
rejoindre('bob');
```

Qu'affiche ce code ? Que vaut `placesLibres` à la fin ? Comment le corriger ?

::: details Réponse
Les deux joueurs obtiennent la place et `placesLibres` vaut `-1`. Pendant l'`await` de `alice`, `bob`
fait son test `placesLibres > 0`, qui est encore vrai.

Même sur un seul thread, **un `await` au milieu d'une section critique ouvre la porte aux race conditions**.
Correction : réserver *avant* l'`await` (`placesLibres--` puis enregistrement, avec annulation en cas d'échec),
ou faire le test et la modification dans la même opération atomique (une transaction SQL, au TD3).
:::

### Exercice 6 — d'un callback à une promesse

Une ancienne bibliothèque expose `chargerProfil(id, callback)` où `callback(err, profil)`.
Écrivez `chargerProfilAsync(id)` qui renvoie une promesse, de deux façons :

1. à la main avec `new Promise((resolve, reject) => …)` ;
2. avec `util.promisify`.

::: details Réponse
```js
function chargerProfilAsync(id) {
  return new Promise((resolve, reject) => {
    chargerProfil(id, (err, profil) => (err ? reject(err) : resolve(profil)));
  });
}

import { promisify } from 'node:util';
const chargerProfilAsync2 = promisify(chargerProfil);
```
Pour les fichiers, Node fournit directement les versions promesses : `import { readFile } from 'node:fs/promises'`.
:::

## 2. Le calcul Elo — `src/elo.ts` (15 min)

Le classement Elo estime le niveau d'un joueur. Avant un match entre A (Elo `rA`) et B (Elo `rB`),
le **score attendu** de A (sa probabilité de gagner) est :

```
E_A = 1 / (1 + 10^((rB − rA) / 400))
```

Après le match, avec `S_A` le score réel de A (1 victoire, 0,5 nul, 0 défaite) et `K` le facteur
de sensibilité (32 par défaut) :

```
nouvel Elo de A = rA + K × (S_A − E_A)
nouvel Elo de B = rB − K × (S_A − E_A)
```

Exemple : deux joueurs à 1200, A gagne. `E_A = 0,5`, donc A gagne `32 × 0,5 = 16` points : **1216 / 1184**.

### À vous

Dans `src/elo.ts` :

- `expectedScore(ratingA: number, ratingB: number): number` ;
- `computeElo(ratingA: number, ratingB: number, scoreA: Score, k = 32): { a: number; b: number }` :
  - les nouveaux Elo sont des **entiers** (`Math.round`) ;
  - ce que gagne A, B le perd : la somme `a + b` doit rester égale à `ratingA + ratingB` (à 1 près).

::: tip Astuce
Arrondissez **la variation** plutôt que chacun des deux Elo : la somme est alors conservée exactement.
:::

## 3. Utilitaires asynchrones — `src/async-utils.ts` (20 min)

Ces deux fonctions serviront au TD4 (ready check de 10 s) et dans Arena.

### Rappels

```ts
const timer = setTimeout(() => console.log('trop tard'), 5000);
clearTimeout(timer); // annule : le callback ne sera jamais appelé

const controller = new AbortController();
controller.signal.addEventListener('abort', () => console.log('annulé :', controller.signal.reason));
controller.abort(); // signal.aborted = true ; signal.reason = une DOMException « AbortError »
```

Une promesse se construit avec `new Promise<T>((resolve, reject) => { … })`. `Promise.race([p1, p2])`
se termine comme la première des deux promesses à se terminer.

### À vous

- `wait(ms: number, signal?: AbortSignal): Promise<void>` : se résout après `ms` millisecondes.
  Si le signal est annulé (avant ou pendant l'attente), la promesse est **rejetée avec `signal.reason`**
  et le timer est **supprimé**.
- `withTimeout<T>(promise: Promise<T>, ms: number): Promise<T>` : se comporte comme `promise`, mais
  est rejetée avec une `TimeoutError` (classe fournie dans le fichier) si elle n'est pas terminée après `ms` ms.
  Le timer doit être supprimé **dans tous les cas** (sinon le processus reste vivant inutilement).

::: warning Piège : le timer oublié
Si `withTimeout(fetchJoueur(), 30_000)` se termine en 10 ms mais que vous ne supprimez pas le timer,
Node garde une tâche en attente pendant 30 s : un script ne se termine pas, un test reste bloqué.
`verify` le contrôle. Pensez à `finally`.
:::

::: tip Tester le temps sans attendre
Les vérifications utilisent `mock.timers` de `node:test` : une horloge simulée qu'on avance à la main
(`mock.timers.tick(1000)`). Vous l'utiliserez vous-mêmes au TD3.
:::

## 4. Rejouer un historique — `src/replay.ts` (15 min)

`data/matches.json` contient un tableau de matchs :

```json
[
  { "playerA": "dave", "playerB": "frank", "scoreA": 1, "playedAt": "2026-09-01T18:00:00.000Z" }
]
```

### À vous

- `loadMatches(path: string): Promise<MatchInput[]>` lit le fichier avec `readFile` de `node:fs/promises` puis `JSON.parse`.
  - fichier absent : l'erreur de lecture est propagée (ne la masquez pas) ;
  - contenu qui n'est pas un tableau JSON : `InvalidMatchFileError` avec `index = -1` ;
  - match invalide : `InvalidMatchFileError` dont la propriété `index` est la position (à partir de 0)
    du **premier** match invalide. Un match est valide si `playerA` et `playerB` sont des chaînes non vides
    et différentes, `scoreA` vaut 0, 0.5 ou 1, et `playedAt` (facultatif) est une chaîne.
- `replay(matches: MatchInput[], initialElo = 1200, k = 32): LeaderboardEntry[]` :
  - rejoue les matchs **dans l'ordre**, chaque joueur commençant à `initialElo` ;
  - renvoie le classement trié par **Elo décroissant, puis nom croissant** ;
  - `rank` commence à 1 ; `id` = le nom du joueur (il n'y a pas encore de base de données).

::: tip Structure de données
Une `Map<string, number>` (nom → Elo courant) suffit. `[...map]` la transforme en tableau de paires.
:::

## 5. La CLI `elo-replay` (10 min)

`src/cli/elo-replay.ts` est un script exécutable :

```bash
node src/cli/elo-replay.ts data/matches.json --top 3
# ou : pnpm replay data/matches.json --top 3
```

Sortie attendue, une ligne par joueur, au format exact `<rang>. <nom> <elo>` :

```
1. alice 1264
2. bob 1231
3. carol 1207
```

- `--top N` limite l'affichage aux N premiers (sans `--top` : tout le classement) ;
- fichier absent ou invalide : un message lisible sur **stderr** (`console.error`), **sans stack trace**,
  et un code de sortie **1** (`process.exitCode = 1`).

::: tip Lire les arguments
`parseArgs` de `node:util` lit `process.argv` pour vous :
`parseArgs({ allowPositionals: true, options: { top: { type: 'string' } } })`.
:::

## Vérifier

```bash
pnpm verify td1
pnpm typecheck
pnpm lint
```

Les 11 points du TD1 doivent être ✅. Pensez à commiter et pousser : la CI rejoue la vérification.

## Brique réutilisée dans le TP

Dans Arena, vous reprendrez **tels quels** : les types du domaine, `expectedScore` et `computeElo`
(étendus au 2v2 avec l'Elo moyen d'équipe), et `wait` / `withTimeout` pour les délais du matchmaking.

## Pour aller plus loin (travail personnel)

- Ajoutez une option `--k <valeur>` à la CLI.
- Rejouez `data/matches.json` avec K = 16 et K = 64 : quel classement est le plus « nerveux » ?
- Écrivez `retry(fn, { attempts, delayMs })` qui relance une fonction asynchrone en échec, en utilisant `wait`.
- Mesurez avec `performance.now()` le temps de `replay()` sur 1 million de matchs générés aléatoirement.
