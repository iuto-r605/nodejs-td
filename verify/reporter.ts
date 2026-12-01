/**
 * Reporter `node:test` qui affiche les résultats sous forme de checklist.
 *
 *   TD3 — Persistance & tests
 *     ✅ Le repository SQLite implémente PlayerRepository
 *     ❌ recordMatch() est atomique
 *        → Attendu : …
 *          Indice : …
 *     3/4 — il reste 1 point à corriger
 *
 * Vous n'avez pas besoin de modifier ce fichier.
 */
import { styleText } from 'node:util';

interface TestEventData {
  name: string;
  nesting: number;
  file?: string;
  details?: { type?: string; error?: unknown };
}

interface TestEvent {
  type: string;
  data: TestEventData;
}

interface Item {
  name: string;
  ok: boolean;
  explanation: string[];
}

type Style = Parameters<typeof styleText>[0];

function color(style: Style, text: string): string {
  try {
    return styleText(style, text, { stream: process.stdout });
  } catch {
    return text;
  }
}

function errorProps(error: unknown): { message: string; failureType?: string; name?: string } {
  if (error && typeof error === 'object') {
    const e = error as { message?: unknown; failureType?: unknown; cause?: unknown; name?: unknown };
    const failureType = typeof e.failureType === 'string' ? e.failureType : undefined;
    // node:test enveloppe l'erreur d'origine dans `cause`.
    if (e.cause && typeof e.cause === 'object') {
      const c = e.cause as { message?: unknown; name?: unknown };
      return {
        message: typeof c.message === 'string' ? c.message : String(e.cause),
        failureType,
        name: typeof c.name === 'string' ? c.name : undefined,
      };
    }
    if (e.cause !== undefined && e.cause !== null) {
      return { message: String(e.cause), failureType };
    }
    return { message: typeof e.message === 'string' ? e.message : String(error), failureType };
  }
  return { message: String(error) };
}

/** Transforme une erreur de test en quelques lignes lisibles (jamais de stack trace). */
function explain(error: unknown): string[] {
  const { message, failureType, name } = errorProps(error);
  if (failureType === 'testTimeoutFailure') {
    return [
      'Le test n’a pas terminé à temps (délai dépassé).',
      'Indice : une promesse qui ne se résout jamais, un timer non nettoyé ou une boucle bloquante ?',
    ];
  }
  if (failureType === 'cancelledByParent') {
    return ['Test annulé (le fichier de vérification s’est arrêté avant la fin).'];
  }
  const trimmed = message.trim();
  if (trimmed.startsWith('TODO(') || /^TODO\(/m.test(trimmed)) {
    const todo = trimmed.split('\n').find((l) => l.startsWith('TODO(')) ?? trimmed;
    return [`Pas encore implémenté (${todo})`];
  }
  if (trimmed.includes('Attendu')) {
    // assert ajoute parfois un diff après une ligne vide : on ne garde que notre message.
    const own = trimmed.slice(trimmed.indexOf('Attendu')).split(/\n\s*\n/)[0];
    return own.split('\n').map((l) => l.trim()).filter(Boolean);
  }
  const firstLine = trimmed.split('\n')[0] || 'erreur inconnue';
  const prefix = name && name !== 'Error' && !firstLine.startsWith(name) ? `${name} : ` : '';
  return [`Erreur inattendue : ${prefix}${firstLine}`];
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n > 1 ? 's' : ''}`;
}

export default async function* checklistReporter(
  source: AsyncIterable<TestEvent>,
): AsyncGenerator<string, void, unknown> {
  let pending: Item[] = [];
  let totalOk = 0;
  let total = 0;
  let sections = 0;

  function renderSection(title: string, items: Item[]): string {
    const lines: string[] = ['', color('bold', title)];
    let ok = 0;
    for (const item of items) {
      if (item.ok) {
        ok++;
        lines.push(`  ✅ ${item.name}`);
      } else {
        lines.push(`  ❌ ${item.name}`);
        item.explanation.forEach((l, i) => {
          lines.push(`${i === 0 ? '     → ' : '       '}${l}`);
        });
      }
    }
    const remaining = items.length - ok;
    const summary =
      remaining === 0
        ? color('green', `  ${ok}/${items.length} — tout est bon !`)
        : color('red', `  ${ok}/${items.length} — il reste ${plural(remaining, 'point')} à corriger`);
    lines.push(summary);
    totalOk += ok;
    total += items.length;
    sections++;
    return lines.join('\n') + '\n';
  }

  for await (const event of source) {
    const { type, data } = event;
    if (type !== 'test:pass' && type !== 'test:fail') continue;
    const ok = type === 'test:pass';

    if (data.nesting === 1) {
      pending.push({ name: data.name, ok, explanation: ok ? [] : explain(data.details?.error) });
      continue;
    }
    if (data.nesting === 0) {
      if (data.details?.type === 'suite' || pending.length > 0) {
        yield renderSection(data.name, pending);
      } else {
        // Le fichier de vérification lui-même n'a pas pu s'exécuter.
        yield renderSection(data.name, [
          {
            name: 'Chargement du fichier de vérification',
            ok,
            explanation: ok ? [] : ['Le fichier n’a pas pu s’exécuter.', ...explain(data.details?.error)],
          },
        ]);
      }
      pending = [];
    }
    // Les niveaux plus profonds (nesting ≥ 2) ne sont pas affichés.
  }

  if (sections > 0) {
    const line =
      totalOk === total
        ? color('green', `Total : ${totalOk}/${total} — bravo, tout est vert !`)
        : color('yellow', `Total : ${totalOk}/${total} — encore ${plural(total - totalOk, 'point')} à corriger`);
    yield `\n${line}\n`;
  }
}
