import { describe, expect, it } from 'vitest';
import { createWave } from '../src/core/wave';
import { createRng } from '../src/core/rng';

/** Runs a wave for `seconds` at a fixed dt, collecting breach events. */
function runWave(wave: ReturnType<typeof createWave>, seconds: number, dt = 1 / 60) {
  const breaches: number[] = [];
  let t = 0;
  while (t < seconds) {
    for (const event of wave.tick(dt)) breaches.push(event.enemy.id);
    t += dt;
  }
  return breaches;
}

describe('seeded RNG', () => {
  it('is deterministic: same seed → same sequence', () => {
    const a = createRng('siege-42');
    const b = createRng('siege-42');
    const seqA = Array.from({ length: 50 }, () => a.next());
    const seqB = Array.from({ length: 50 }, () => b.next());
    expect(seqA).toEqual(seqB);
  });

  it('different seeds produce different sequences', () => {
    const a = createRng('alpha');
    const b = createRng('beta');
    const seqA = Array.from({ length: 20 }, () => a.next());
    const seqB = Array.from({ length: 20 }, () => b.next());
    expect(seqA).not.toEqual(seqB);
  });

  it('next() stays in [0, 1)', () => {
    const rng = createRng('bounds');
    for (let i = 0; i < 200; i++) {
      const v = rng.next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('int()/range() respect their bounds', () => {
    const rng = createRng('ints');
    for (let i = 0; i < 100; i++) {
      const v = rng.int(5);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(5);
      const r = rng.range(3, 7);
      expect(r).toBeGreaterThanOrEqual(3);
      expect(r).toBeLessThanOrEqual(7);
    }
    expect(() => rng.int(0)).toThrow(RangeError);
  });

  it('pick() returns members and throws on empty', () => {
    const rng = createRng('pick');
    const items = ['a', 'b', 'c'];
    for (let i = 0; i < 50; i++) expect(items).toContain(rng.pick(items));
    expect(() => rng.pick([])).toThrow(RangeError);
  });

  it('chance() matches its probability over many draws', () => {
    const rng = createRng('chance');
    let hits = 0;
    const n = 2000;
    for (let i = 0; i < n; i++) if (rng.chance(0.3)) hits++;
    expect(hits / n).toBeGreaterThan(0.25);
    expect(hits / n).toBeLessThan(0.35);
  });

  it('shuffle() is a permutation and deterministic per seed', () => {
    const a = createRng('shuffle');
    const b = createRng('shuffle');
    const src = [1, 2, 3, 4, 5, 6, 7, 8];
    const sa = a.shuffle([...src]);
    const sb = b.shuffle([...src]);
    expect(sa).toEqual(sb);
    expect([...sa].sort((x, y) => x - y)).toEqual(src);
  });

  it('fork() is deterministic per label and differs across labels', () => {
    const f1 = createRng('base').fork('wave');
    const f2 = createRng('base').fork('wave');
    const f3 = createRng('base').fork('other');
    const seq1 = Array.from({ length: 10 }, () => f1.next());
    const seq2 = Array.from({ length: 10 }, () => f2.next());
    const seq3 = Array.from({ length: 10 }, () => f3.next());
    expect(seq1).toEqual(seq2);
    expect(seq1).not.toEqual(seq3);
  });
});

describe('wave spawner: spawn cadence', () => {
  it('spawns enemies on a deterministic cadence', () => {
    const wave = createWave({ seed: 'cadence', spawnInterval: 1 });
    // First spawn fires on the first tick (t = 0, nextSpawnAt starts at 0).
    expect(wave.state().enemies.length).toBe(0);
    wave.tick(0);
    expect(wave.state().enemies.length).toBe(1);
    for (let i = 0; i < 30; i++) wave.tick(1);
    // ~30 seconds at 1s cadence → ~30 spawns (±20% jitter).
    const s = wave.state();
    expect(s.spawnCount).toBeGreaterThanOrEqual(24);
    expect(s.spawnCount).toBeLessThanOrEqual(36);
  });

  it('cadence tightens as waves advance', () => {
    const wave = createWave({ seed: 'tighten', spawnInterval: 2, spawnsPerWave: 4 });
    const early: number[] = [];
    for (let i = 0; i < 10; i++) {
      wave.tick(1);
      early.push(wave.state().spawnCount);
    }
    const earlyRate = wave.state().spawnCount / 10;
    // Run long enough that many waves have passed.
    for (let i = 0; i < 200; i++) wave.tick(1);
    const lateRate =
      (wave.state().spawnCount - early[9]) / 200;
    expect(wave.state().wave).toBeGreaterThan(5);
    expect(lateRate).toBeGreaterThan(earlyRate);
  });

  it('respects the maxEnemies cap', () => {
    const wave = createWave({ seed: 'cap', spawnInterval: 0.5, maxEnemies: 5 });
    runWave(wave, 30);
    expect(wave.state().enemies.length).toBeLessThanOrEqual(5);
    // Manual spawn at the cap returns null.
    while (wave.spawn() !== null) {
      /* fill */
    }
    expect(wave.state().enemies.length).toBe(5);
    expect(wave.spawn()).toBeNull();
  });

  it('every spawned enemy carries a valid frame and in-range position', () => {
    const wave = createWave({ seed: 'valid', spawnInterval: 0.5 });
    runWave(wave, 20);
    const s = wave.state();
    expect(s.enemies.length).toBeGreaterThan(0);
    for (const e of s.enemies) {
      expect(e.trace.frames.length).toBeGreaterThan(0);
      expect(typeof e.frame.fn).toBe('string');
      expect(e.x).toBeGreaterThanOrEqual(0);
      expect(e.x).toBeLessThan(1);
      expect(e.y).toBeGreaterThanOrEqual(0);
      expect(e.y).toBeLessThan(1);
      expect(e.speed).toBeGreaterThan(0);
      expect(e.hp).toBe(e.maxHp);
    }
    // Ids are unique.
    const ids = s.enemies.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('is fully deterministic: same seed + same ticks → same state', () => {
    const a = createWave({ seed: 'repro', spawnInterval: 0.7 });
    const b = createWave({ seed: 'repro', spawnInterval: 0.7 });
    for (let i = 0; i < 120; i++) {
      a.tick(1 / 30);
      b.tick(1 / 30);
    }
    const sa = a.state();
    const sb = b.state();
    expect(sa.spawnCount).toBe(sb.spawnCount);
    expect(sa.wave).toBe(sb.wave);
    expect(sa.breaches).toBe(sb.breaches);
    expect(sa.enemies.map((e) => [e.id, e.frame, e.x, e.y])).toEqual(
      sb.enemies.map((e) => [e.id, e.frame, e.x, e.y]),
    );
  });

  it('different seeds produce different waves', () => {
    const a = createWave({ seed: 'alpha', spawnInterval: 0.5 });
    const b = createWave({ seed: 'beta', spawnInterval: 0.5 });
    runWave(a, 10);
    runWave(b, 10);
    expect(a.state().enemies.map((e) => e.x)).not.toEqual(
      b.state().enemies.map((e) => e.x),
    );
  });
});

describe('wave spawner: descent', () => {
  it('enemies descend at their speed', () => {
    const wave = createWave({ seed: 'descent', spawnInterval: 10, speed: 0.1 });
    const enemy = wave.spawn();
    expect(enemy).not.toBeNull();
    expect(enemy!.y).toBe(0);
    wave.tick(1);
    expect(wave.state().enemies[0].y).toBeCloseTo(0.1, 6);
    wave.tick(5);
    expect(wave.state().enemies[0].y).toBeCloseTo(0.6, 6);
  });

  it('tick(0) fires the t = 0 spawn; negative dt is a no-op', () => {
    const wave = createWave({ seed: 'noop', spawnInterval: 1, speed: 0.1 });
    expect(wave.tick(-1)).toEqual([]);
    expect(wave.state().time).toBe(0);
    expect(wave.state().spawnCount).toBe(0);
    wave.tick(0); // first spawn fires at t = 0
    expect(wave.state().spawnCount).toBe(1);
    expect(wave.state().enemies[0].y).toBe(0);
  });

  it('higher waves descend faster', () => {
    const slow = createWave({ seed: 'speed', spawnInterval: 100, speed: 0.05 });
    const fast = createWave({ seed: 'speed', spawnInterval: 100, speed: 0.05 });
    // Push `fast` to wave 5 by spawning past spawnsPerWave (8 per wave).
    for (let i = 0; i < 32; i++) fast.spawn();
    const eSlow = slow.spawn()!;
    const eFast = fast.spawn()!;
    expect(fast.state().wave).toBeGreaterThan(slow.state().wave);
    expect(eFast.speed).toBeGreaterThan(eSlow.speed);
  });
});

describe('wave spawner: baseline breach', () => {
  it('breaches when an enemy reaches the baseline', () => {
    const wave = createWave({ seed: 'breach', spawnInterval: 100, speed: 0.25 });
    wave.tick(0); // fires the first spawn at t = 0
    const enemy = wave.state().enemies[0];
    // 0.25 units/s → breaches after 4 seconds.
    const events = runWave(wave, 5);
    expect(events).toEqual([enemy.id]);
    const s = wave.state();
    expect(s.breaches).toBe(1);
    expect(s.enemies.find((e) => e.id === enemy.id)).toBeUndefined();
  });

  it('breach events carry the enemy, time, and wave', () => {
    const wave = createWave({ seed: 'breach-evt', spawnInterval: 100, speed: 0.5 });
    wave.tick(0);
    const enemy = wave.state().enemies[0];
    const events = wave.tick(2); // 0.5 * 2 = 1.0 → exactly at baseline
    expect(events.length).toBe(1);
    expect(events[0].enemy.id).toBe(enemy.id);
    expect(events[0].time).toBeCloseTo(2, 6);
    expect(events[0].wave).toBe(1);
  });

  it('honors a custom baseline', () => {
    const wave = createWave({ seed: 'custom-baseline', spawnInterval: 100, speed: 0.25, baseline: 0.5 });
    wave.tick(0);
    const events = runWave(wave, 3);
    expect(events.length).toBe(1);
    expect(wave.state().breaches).toBe(1);
  });

  it('breaches accumulate over a long run', () => {
    const wave = createWave({ seed: 'long', spawnInterval: 1, speed: 0.05 });
    runWave(wave, 120);
    const s = wave.state();
    expect(s.breaches).toBeGreaterThan(0);
    expect(s.breaches + s.kills + s.enemies.length).toBe(s.spawnCount);
  });

  it('kills remove enemies and count toward the conservation law', () => {
    const wave = createWave({ seed: 'kill', spawnInterval: 0.5, speed: 0.02 });
    runWave(wave, 30);
    const s = wave.state();
    const victim = s.enemies[0];
    expect(wave.kill(victim.id)).toBe(true);
    expect(wave.state().kills).toBe(1);
    expect(wave.state().enemies.find((e) => e.id === victim.id)).toBeUndefined();
    // Conservation still holds.
    const s2 = wave.state();
    expect(s2.breaches + s2.kills + s2.enemies.length).toBe(s2.spawnCount);
  });

  it('damage() decrements hp and only kills at 0', () => {
    const wave = createWave({ seed: 'hp', spawnInterval: 100 });
    const enemy = wave.spawn()!;
    enemy.hp = 3;
    enemy.maxHp = 3;
    expect(wave.damage(enemy.id, 1)).toBe(false);
    expect(wave.state().enemies[0].hp).toBe(2);
    expect(wave.damage(enemy.id, 2)).toBe(true);
    expect(wave.state().kills).toBe(1);
    expect(wave.damage(enemy.id, 1)).toBe(false); // unknown id
  });

  it('reset() restarts from t = 0 with the same seed', () => {
    const wave = createWave({ seed: 'reset', spawnInterval: 1, speed: 0.1 });
    runWave(wave, 30);
    wave.reset();
    const s = wave.state();
    expect(s.time).toBe(0);
    expect(s.wave).toBe(1);
    expect(s.enemies).toEqual([]);
    expect(s.breaches).toBe(0);
    expect(s.kills).toBe(0);
    expect(s.spawnCount).toBe(0);
    // Deterministic replay after reset: a fresh spawner with the same seed
    // and the same tick sequence must match exactly.
    const fresh = createWave({ seed: 'reset', spawnInterval: 1, speed: 0.1 });
    runWave(wave, 30);
    runWave(fresh, 30);
    expect(wave.state().enemies.map((e) => [e.id, e.x, e.y])).toEqual(
      fresh.state().enemies.map((e) => [e.id, e.x, e.y]),
    );
  });
});