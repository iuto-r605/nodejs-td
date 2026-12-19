# R6.05 — Développement avancé NodeJS

Bienvenue dans les travaux dirigés du module R6.05 (BUT3 informatique).

## Le principe

Pendant les 6 TD, vous construisez **un seul projet TypeScript** dans ce dépôt. Chaque TD ajoute une
brique qui sera **réutilisée telle quelle** dans le projet de TP **Arena**, un serveur de matchmaking
pour un jeu compétitif fictif : joueurs, matchs, classement Elo, file d'attente, temps réel.

| TD | Thème | Durée | Brique livrée → reprise dans Arena |
|---|---|---|---|
| [TD1](./td1) | Fondamentaux & async | 1h30 | `computeElo`, utilitaires async, types du domaine |
| [TD2](./td2) | API HTTP | 1h30 | API `/players` + `/leaderboard` (Fastify, couches) |
| [TD3](./td3) | Persistance & tests | 1h30 | Repository SQLite, transaction, harnais de tests |
| [TD4](./td4) | Événements, timers & temps réel | 1h30* | Ready check, salons WebSocket, helper SSE |
| [TD5](./td5) | Streams & workers | 1h30* | Import/export CSV en stream, calcul dans un worker |
| [TD6](./td6) | Sécurité & mise en prod | 1h30* | Auth HTTP + WebSocket, configuration, Dockerfile |

\* Les TD4 à TD6 commencent par un **questionnaire individuel de 10 minutes** (sans aide) sur les
séances précédentes, suivi de 5 minutes de correction collective : relisez votre code et celui de votre binôme avant de venir.

## La stack

- **Node.js 24** exécute directement le TypeScript (`node src/server.ts`) : pas de compilation en développement.
- **Fastify** pour HTTP, **`node:sqlite`** pour la base, **`node:test`** pour les tests.
- **pnpm** pour les dépendances.

## L'auto-vérification

Chaque TD a sa suite de vérification. Lancez-la aussi souvent que vous voulez :

```bash
pnpm verify td2          # TD1 + TD2 (cumulatif)
pnpm verify --only td2   # uniquement le TD2
```

```
TD2 — API HTTP
  ✅ node:http : GET /health et 404 JSON
  ❌ POST /players valide le corps (400 VALIDATION)
     → Attendu : POST /players {} → statut 400, reçu 500 (…).
       Indice : schéma TypeBox (minLength, maxLength, pattern) + setErrorHandler…
  8/9 — il reste 1 point à corriger
```

Les vérifications ne contrôlent que ce que l'énoncé impose : **noms de fichiers, exports, routes et
formats de réponse**. Respectez-les à la lettre ; pour le reste, vous êtes libres.

::: warning La vérification n'est pas la note
`verify` vous aide à savoir où vous en êtes. L'évaluation utilise des tests plus complets (cas limites)
et regarde aussi la qualité du code. Coder « juste pour passer les tests » ne suffit pas.
:::

Commencez par la page [Préparation](./preparation).
