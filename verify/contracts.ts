import assert from 'node:assert/strict';
import type { PlayerRepository } from '../src/repositories/player-repository.ts';
import { msg } from './helpers.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Batterie commune aux deux implémentations de PlayerRepository (réutilisée au TD3).
 */
export async function checkRepositoryContract(repo: PlayerRepository, label: string): Promise<void> {
  const alice = await repo.create('alice');
  assert.ok(
    alice && UUID.test(String(alice.id)) && alice.name === 'alice' && alice.elo === 1200,
    msg(`${label}.create("alice") renvoie { id: <uuid>, name: "alice", elo: 1200 }, reçu ${JSON.stringify(alice)}.`, 'crypto.randomUUID() et Elo 1200 par défaut.'),
  );
  const bob = await repo.create('bob', 1500);
  assert.equal(bob.elo, 1500, msg(`${label}.create("bob", 1500) crée bob avec 1500 d’Elo.`, 'le 2e paramètre est l’Elo initial.'));
  assert.deepEqual(await repo.findById(alice.id), alice, msg(`${label}.findById(id) renvoie le joueur.`, 'recherche par id.'));
  assert.deepEqual(await repo.findByName('bob'), bob, msg(`${label}.findByName("bob") renvoie bob.`, 'recherche par nom.'));
  assert.equal(await repo.findById('inconnu'), null, msg(`${label}.findById(id inconnu) renvoie null.`, 'null, pas undefined ni une exception.'));
  assert.equal(await repo.findByName('inconnu'), null, msg(`${label}.findByName(nom inconnu) renvoie null.`, 'null, pas undefined ni une exception.'));
  await repo.updateElo(alice.id, 1350);
  assert.equal((await repo.findById(alice.id))?.elo, 1350, msg(`${label}.updateElo() modifie l’Elo.`, 'mettez à jour le joueur stocké.'));

  // Classement : Elo décroissant puis nom croissant.
  await repo.create('dave', 1350);
  await repo.create('carol', 1100);
  const all = await repo.leaderboard(1, 10);
  assert.deepEqual(
    all.items.map((e) => [e.rank, e.name, e.elo]),
    [
      [1, 'bob', 1500],
      [2, 'alice', 1350],
      [3, 'dave', 1350],
      [4, 'carol', 1100],
    ],
    msg(`${label}.leaderboard(1, 10) trié par Elo décroissant puis nom croissant, rangs à partir de 1. Reçu ${JSON.stringify(all.items)}.`, 'tri à deux critères.'),
  );
  assert.equal(all.total, 4, msg(`${label}.leaderboard() : total = 4.`, 'total = nombre total de joueurs, pas la taille de la page.'));
  const p2 = await repo.leaderboard(2, 3);
  assert.deepEqual(
    { items: p2.items.map((e) => [e.rank, e.name]), page: p2.page, pageSize: p2.pageSize, total: p2.total },
    { items: [[4, 'carol']], page: 2, pageSize: 3, total: 4 },
    msg(`${label}.leaderboard(2, 3) → { items: [carol (rang 4)], page: 2, pageSize: 3, total: 4 }.`, 'décalage = (page − 1) × pageSize ; le rang est global.'),
  );
}
