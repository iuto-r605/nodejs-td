# Préparation du poste

À faire **avant le TD1** (15 minutes).

## 1. Node.js 24

Vérifiez votre version :

```bash
node --version   # v24.x attendu
```

Si besoin, installez Node 24 (et pas une version plus récente) :

- **Windows** : installeur **v24** sur [nodejs.org](https://nodejs.org/fr/download), ou `winget install OpenJS.NodeJS.24` ;
- **macOS / Linux** : de préférence avec un gestionnaire de versions ([fnm](https://github.com/Schniz/fnm) ou [nvm](https://github.com/nvm-sh/nvm)) : `fnm install 24 && fnm use 24`.

::: tip Pourquoi Node 24 ?
Node 24 exécute les fichiers `.ts` directement (*type stripping*) : il efface les annotations de type
et lance le JavaScript restant. Ni `tsc` ni `ts-node` ne sont nécessaires pour exécuter le code : `tsc` ne sert qu'à **vérifier** les types.
:::

## 2. pnpm

```bash
corepack enable        # active pnpm livré avec Node
pnpm --version
```

Si `corepack` n'est pas disponible : `npm install -g pnpm`.

## 3. Récupérer le dépôt

1. Sur la page GitHub du dépôt du cours (lien sur CELENE) : **Use this template → Create a new repository**,
   propriétaire **votre compte**, nom `r605-td`, visibilité **Private**.
2. Dans votre dépôt : **Settings → Collaborators → Add people**, ajoutez le compte GitHub de l'enseignant
   (indiqué sur CELENE).
3. Remplissez le **formulaire d'inscription sur CELENE** (nom, prénom, compte GitHub, URL du dépôt).

Clonez ensuite **votre** dépôt, puis :

```bash
pnpm install
pnpm verify td1
```

Vous devez obtenir une checklist de ❌ « Pas encore implémenté » : c'est normal, c'est le point de départ.

## 4. VS Code

Extensions conseillées :

- **ESLint** (`dbaeumer.vscode-eslint`) : les erreurs de lint s'affichent dans l'éditeur ;
- le support TypeScript intégré suffit.

Ouvrez le **dossier du dépôt** (pas un dossier parent) pour que VS Code trouve `tsconfig.json`.

## 5. (Optionnel) Devcontainer

Si vous ne pouvez pas installer Node 24, le dépôt contient un `.devcontainer/` : avec Docker et
l'extension **Dev Containers**, faites « Reopen in Container ». Node 24 et pnpm y sont installés et
`pnpm install` est lancé automatiquement. GitHub Codespaces fonctionne aussi.

## 6. Les commandes du projet

| Commande | Rôle |
|---|---|
| `pnpm dev` | lance `src/server.ts` et le relance à chaque modification (`node --watch`) |
| `pnpm test` | lance vos tests (`test/**/*.test.ts`) |
| `pnpm verify [tdN]` | auto-vérification (cumulative) |
| `pnpm verify --only tdN` | auto-vérification d'un seul TD |
| `pnpm typecheck` | vérification des types (`tsc --noEmit`) |
| `pnpm lint` | ESLint |
| `pnpm docs:dev` | ces énoncés en local |

## Règles TypeScript propres à Node

Comme Node se contente d'**effacer** les types, certaines syntaxes TypeScript qui *génèrent* du code
sont interdites (le `tsconfig.json` les signale avec `erasableSyntaxOnly`) :

| ❌ Interdit | ✅ À la place |
|---|---|
| `enum Mode { A, B }` | `type Mode = 'A' \| 'B'` |
| `constructor(private repo: Repo) {}` | déclarer le champ puis `this.repo = repo` |
| `namespace X {}` | un module (fichier) |
| `import { Player } from './types'` | `import type { Player } from './types.ts'` |

::: warning Extensions obligatoires
Les imports relatifs **doivent** se terminer par `.ts` : `import { computeElo } from './elo.ts'`.
Sans extension, Node ne trouve pas le fichier.
:::
