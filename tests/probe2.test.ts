import { it } from 'vitest';
import { createGame } from '../src/core/reducer';

it('probe', () => {
  const game = createGame({ seed: 'fix', spawnInterval: 1, bugRatio: 1 });
  game.tick(0);
  const s = game.state();
  console.log('enemies:', s.enemies.length, 'targetId:', s.targetId, 'targetText:', JSON.stringify(s.targetText));
  console.log('fixFor:', game.fixFor(s.targetId!));
});
