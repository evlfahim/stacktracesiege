import { describe, it, expect } from 'vitest';
import { createWave } from '../src/core/wave';
import { createGenerator } from '../src/core/generator';

describe('difficulty curve', () => {
  it('generator frame length increases with level', () => {
    const lengths = [1, 2, 3, 4, 5].map((level) => {
      const gen = createGenerator({ seed: 'diff', corpusRatio: 0, level });
      let total = 0;
      const n = 60;
      for (let i = 0; i < n; i++) {
        const g = gen.generate();
        const f = g.trace.frames[0];
        total += f.fn.length + f.file.length;
      }
      return total / n;
    });
    for (let i = 1; i < lengths.length; i++) {
      expect(lengths[i]).toBeGreaterThan(lengths[i - 1]);
    }
  });

  it('generator trace depth increases with level', () => {
    const depths = [1, 3, 5].map((level) => {
      const gen = createGenerator({ seed: 'depth', corpusRatio: 0, level });
      let total = 0;
      const n = 60;
      for (let i = 0; i < n; i++) total += gen.generate().trace.frames.length;
      return total / n;
    });
    expect(depths[1]).toBeGreaterThan(depths[0]);
    expect(depths[2]).toBeGreaterThan(depths[1]);
  });

  it('wave level scales with wave depth', () => {
    const wave = createWave({ seed: 'curve', spawnsPerWave: 2, spawnInterval: 0.01 });
    expect(wave.level()).toBe(1);
    // Force several spawns to push the wave number up.
    for (let i = 0; i < 10; i++) wave.spawn();
    expect(wave.level()).toBeGreaterThan(1);
    expect(wave.state().wave).toBeGreaterThan(1);
  });

  it('wave level respects the starting level option', () => {
    const wave = createWave({ seed: 'curve2', level: 3, spawnsPerWave: 2 });
    expect(wave.level()).toBe(3);
    wave.spawn(); wave.spawn();
    expect(wave.level()).toBe(4);
  });

  it('deeper waves produce longer frames on average', () => {
    const wave = createWave({ seed: 'curve3', spawnsPerWave: 2, spawnInterval: 0.01 });
    // Spawn many enemies across waves and compare average frame length early vs late.
    const early: number[] = [];
    const late: number[] = [];
    for (let i = 0; i < 40; i++) {
      const e = wave.spawn();
      if (!e) break;
      const len = e.frame.fn.length + e.frame.file.length;
      if (i < 10) early.push(len);
      else if (i >= 30) late.push(len);
    }
    const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
    expect(avg(late)).toBeGreaterThan(avg(early));
  });
});
