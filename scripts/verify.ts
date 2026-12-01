/**
 * Auto-vérification des TD.
 *
 *   pnpm verify        → vérifie tous les TD
 *   pnpm verify td3    → vérifie TD1, TD2 et TD3 (cumulatif)
 *   pnpm verify --only td3 → vérifie uniquement le TD3
 *
 * Vous n'avez pas besoin de modifier ce fichier.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const TARGETS = ['td1', 'td2', 'td3', 'td4', 'td5', 'td6'] as const;

const root = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2).map((a) => a.toLowerCase());
const only = args.includes('--only');
const arg = args.find((a) => !a.startsWith('--'));

let selected: readonly string[] = TARGETS;
if (only && !arg) {
  console.error('--only attend une cible. Exemple : pnpm verify --only td3');
  process.exit(2);
}
if (arg) {
  const index = TARGETS.indexOf(arg as (typeof TARGETS)[number]);
  if (index === -1) {
    console.error(`Cible inconnue : « ${arg} ». Cibles possibles : ${TARGETS.join(', ')}.`);
    console.error('Exemples : pnpm verify td3   |   pnpm verify --only td3');
    process.exit(2);
  }
  // --only tdN : uniquement ce TD ; sinon cumulatif (td1 … tdN).
  selected = only ? [TARGETS[index]] : TARGETS.slice(0, index + 1);
}

const files = selected.map((t) => `verify/${t}.ts`).filter((f) => existsSync(new URL(`../${f}`, import.meta.url)));

const env: NodeJS.ProcessEnv = { ...process.env };
delete env.NODE_TEST_CONTEXT;

const result = spawnSync(
  process.execPath,
  [
    '--disable-warning=ExperimentalWarning',
    '--test',
    '--test-concurrency=1',
    '--test-force-exit',
    '--test-reporter=./verify/reporter.ts',
    ...files,
  ],
  { cwd: root, stdio: 'inherit', env },
);

if (result.error) {
  console.error(`Impossible de lancer node --test : ${result.error.message}`);
  process.exit(1);
}
process.exit(result.status ?? 1);
