/**
 * Exemple de test avec le runner natif de Node (node:test).
 * Lancez : pnpm test
 *
 * Au TD3, vous écrirez VOS tests dans ce dossier (fichiers *.test.ts) :
 * au moins 5 tests, qui doivent tous passer.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

describe('exemple', () => {
  it('additionne deux nombres', () => {
    assert.equal(1 + 1, 2);
  });
});
