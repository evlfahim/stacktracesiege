import { it } from 'vitest';
import { createGame } from '../src/core/reducer';
it('dbg reset', () => {
  const a = createGame({ seed: 'replay', spawnInterval: 1 });
  const b = createGame({ seed: 'replay', spawnInterval: 1 });
  for (const g of [a, b]) { g.tick(1); g.tick(1); g.tick(1); }
  a.reset();
  console.log('a enemies', a.state().enemies.length, 'b enemies', b.state().enemies.length);
  console.log('a time', a.state().time, 'b time', b.state().time);
  console.log('a targetId', a.state().targetId, 'b targetId', b.state().targetId);
  console.log('a wave', a.state().wave, 'b wave', b.state().wave);
});
