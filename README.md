# R6.05 — Développement avancé NodeJS : travaux dirigés

Dépôt de travail des 6 TD. Un seul projet TypeScript, que vous complétez de TD en TD :
chaque TD produit une brique réutilisée telle quelle dans le projet **Arena** (TP).

## Énoncés

Les énoncés sont dans [`docs/`](docs/) (site VitePress). Pour les lire dans le navigateur :

```bash
pnpm docs:dev      # puis ouvrez l'URL affichée (http://localhost:5173)
```

Commencez par [`docs/preparation.md`](docs/preparation.md), puis [`docs/td1.md`](docs/td1.md).

## Installation

Prérequis : **Node.js 24** et **pnpm** (voir la page « Préparation »).

```bash
pnpm install
pnpm verify td1    # vérifie le TD1
```

## Commandes

| Commande | Rôle |
|---|---|
| `pnpm dev` | lance le serveur (`src/server.ts`) et le relance à chaque modification |
| `pnpm test` | lance **vos** tests (`test/**/*.test.ts`) |
| `pnpm verify` | vérifie tous les TD |
| `pnpm verify td3` | vérifie TD1, TD2 et TD3 (cumulatif : détecte les régressions) |
| `pnpm verify --only td3` | vérifie uniquement le TD3 |
| `pnpm typecheck` | vérifie les types (`tsc --noEmit`) |
| `pnpm lint` | analyse le code avec ESLint |
| `pnpm replay data/matches.json` | CLI du TD1 |
| `pnpm generate:csv` | génère un historique CSV pour le TD5 |

## Auto-vérification

`pnpm verify` affiche une checklist : chaque ❌ indique **ce qui est attendu** et donne un **indice**.
« Pas encore implémenté » signifie que la fonction contient encore son `throw new Error('TODO(…)')`.

Les vérifications sont des tests « boîte noire » : elles n'imposent que ce que l'énoncé demande
(noms de fichiers, exports, routes, formats). Ne modifiez pas `verify/` ni `scripts/verify.ts`.

La même vérification tourne en CI à chaque push (`.github/workflows/verify.yml`, `.gitlab-ci.yml`).
Sur GitHub Classroom, `.github/workflows/classroom.yml` attribue 10 points par TD (`pnpm verify --only tdN`).

## Organisation du code

```
src/
  domain/types.ts        types partagés (fourni)
  elo.ts, async-utils.ts, replay.ts, cli/   TD1
  http-vanilla.ts, app.ts, errors.ts, repositories/, services/   TD2
  db/, repositories/sqlite-*, repositories/match-repository.ts    TD3
  events/, realtime/      TD4
  csv/, workers/          TD5
  auth/, config.ts, server.ts   TD6
migrations/   scripts SQL versionnés (TD3, TD6)
test/         vos tests
verify/       suites d'auto-vérification (ne pas modifier)
```
