import { describe, it } from 'vitest';
import { createGame } from '../src/core/reducer';

describe('probe', () => {
  it('state materializes target', () => {
    const game = createGame({ seed: 'probe', spawnInterval: 1 });
    const s = game.state();
    console.log('fresh: targetId', s.targetId, 'targetText', JSON.stringify(s.targetText), 'enemies', s.enemies.length);
    const s2 = game.tick(0);
    console.log('tick0: enemies', s2.enemies.length, 'targetId', s2.targetId, 'targetText', JSON.stringify(s2.targetText));
    const s3 = game.state();
    console.log('state after tick0: targetId', s3.targetId, 'targetText', JSON.stringify(s3.targetText));
  });
});
