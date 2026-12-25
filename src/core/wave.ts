/**
 * Seeded wave spawner (pure core — no DOM, no canvas).
 *
 * Owns the enemy lifecycle: spawn cadence, descent toward the baseline,
 * and baseline breaches. Everything is driven by the seeded RNG, so the
 * same seed + the same tick sequence always produces the same wave —
 * waves are reproducible, shareable as a seed string, and testable.
 *
 * Coordinates are normalized: x in [0, 1] (left → right), y in [0, 1]
 * where y = 0 is the top of the screen and y = 1 is the baseline. The
 * renderer (step 9) maps these to pixels; the reducer (step 8) consumes
 * the same state.
 */

import type { Corpus } from './corpus';
import { DEFAULT_CORPUS } from './corpus';
import { createGenerator, type Generator } from './generator';
import { createRng, type Rng } from './rng';
import type { Frame, Trace } from './trace';

/** A descending enemy carrying one stack-trace frame to type. */
export interface Enemy {
  /** Unique, monotonically increasing id within a wave run. */
  id: number;
  /** The parsed trace this enemy carries. */
  trace: Trace;
  /** Error class tag of the source trace, e.g. `TypeError`. */
  errorClass: string;
  /** Provenance of the source trace: sampled from the corpus or synthesized. */
  origin: 'corpus' | 'synthesized';
  /** The specific frame the player types to fire at this enemy. */
  frame: Frame;
  /** Horizontal position in [0, 1]. */
  x: number;
  /** Vertical position in [0, 1]; 0 = top, 1 = baseline. */
  y: number;
  /** Descent speed in baseline-units per second. */
  speed: number;
  /** Hit points; an enemy dies when hp reaches 0. */
  hp: number;
  /** Hit points at spawn (for progress bars in the HUD). */
  maxHp: number;
  /** Wave time (seconds) at which this enemy spawned. */
  spawnedAt: number;
}

/** A breach event: an enemy reached the baseline. */
export interface BreachEvent {
  /** The enemy that breached. */
  enemy: Enemy;
  /** Wave time (seconds) of the breach. */
  time: number;
  /** Wave number the breaching enemy belonged to. */
  wave: number;
}

/** Snapshot of the whole wave simulation. */
export interface WaveState {
  /** The seed this wave run was created from. */
  seed: string;
  /** Current wave time in seconds (accumulated via `tick`). */
  time: number;
  /** Current wave number (1-based; increases every `spawnsPerWave` spawns). */
  wave: number;
  /** Live enemies, ordered by spawn time. */
  enemies: Enemy[];
  /** Total enemies that reached the baseline. */
  breaches: number;
  /** Total enemies killed (hp reached 0). */
  kills: number;
  /** Total enemies spawned so far. */
  spawnCount: number;
  /** Wave time at which the next automatic spawn occurs. */
  nextSpawnAt: number;
}

/** Options for the wave spawner. */
export interface WaveOptions {
  /** Seed string (or number) for reproducibility. */
  seed?: string | number;
  /** Starting difficulty level (1-based, clamped to ≥ 1). */
  level?: number;
  /** Corpus to sample enemy traces from. Defaults to the bundled corpus. */
  corpus?: Corpus;
  /** Baseline position in normalized units (default 1). */
  baseline?: number;
  /** Cap on simultaneously live enemies (default 40). */
  maxEnemies?: number;
  /** Base spawn interval in seconds (default 2.5). */
  spawnInterval?: number;
  /** Base descent speed in baseline-units per second (default 0.05). */
  speed?: number;
  /** Spawns per wave before the wave number increases (default 8). */
  spawnsPerWave?: number;
}

/** Base spawn interval (seconds) at wave 1. */
const DEFAULT_SPAWN_INTERVAL = 2.5;
/** Base descent speed (baseline-units per second) at wave 1. */
const DEFAULT_SPEED = 0.05;
/** Floor on the spawn interval so cadence never collapses to zero. */
const MIN_SPAWN_INTERVAL = 0.4;
/** Cadence tightening per wave (interval *= this each wave). */
const CADENCE_TIGHTENING = 0.92;
/** Speed growth per wave (speed *= this each wave). */
const SPEED_GROWTH = 1.08;
/** Jitter applied to the spawn interval (±20%). */
const SPAWN_JITTER = 0.2;

/**
 * Creates a seeded wave spawner.
 *
 * The spawner is deterministic: two spawners with the same seed and the
 * same `tick`/`spawn` call sequence produce identical states forever.
 */
export function createWave(options: WaveOptions = {}) {
  const seed = String(options.seed ?? 'siege');
  const baseline = options.baseline ?? 1;
  // Mutable RNG/generator bindings so `reset()` can re-seed them.
  let rng: Rng = createRng(seed);
  let generator: Generator = createGenerator({
    seed: `${seed}::waves`,
    corpus: options.corpus ?? DEFAULT_CORPUS,
    level: Math.max(1, Math.floor(options.level ?? 1)),
  });
  const baseLevel = Math.max(1, Math.floor(options.level ?? 1));
  const maxEnemies = Math.max(1, Math.floor(options.maxEnemies ?? 40));
  const baseInterval = Math.max(MIN_SPAWN_INTERVAL, options.spawnInterval ?? DEFAULT_SPAWN_INTERVAL);
  const baseSpeed = Math.max(0, options.speed ?? DEFAULT_SPEED);
  const spawnsPerWave = Math.max(1, Math.floor(options.spawnsPerWave ?? 8));

  let time = 0;
  let wave = 1;
  let enemies: Enemy[] = [];
  let breaches = 0;
  let kills = 0;
  let spawnCount = 0;
  let nextId = 1;
  let nextSpawnAt = 0;

  /** Spawn interval for the current wave, with deterministic jitter. */
  function intervalForWave(): number {
    const tightened = baseInterval * Math.pow(CADENCE_TIGHTENING, wave - 1);
    const interval = Math.max(MIN_SPAWN_INTERVAL, tightened);
    const jitter = 1 + (rng.range(-10, 10) / 100) * SPAWN_JITTER; // ±20%
    return Math.max(MIN_SPAWN_INTERVAL, interval * jitter);
  }

  /** Descent speed for the current wave. */
  function speedForWave(): number {
    return baseSpeed * Math.pow(SPEED_GROWTH, wave - 1);
  }

  /** Spawns one enemy immediately (cadence or manual). Returns null at cap. */
  function spawn(): Enemy | null {
    if (enemies.length >= maxEnemies) return null;
    // Difficulty curve: the generator tracks the current wave number,
    // so deeper waves produce deeper traces and longer frames.
    generator.setLevel(baseLevel + wave - 1);
    const generated = generator.generate();
    const frames = generated.trace.frames;
    const frame = frames.length > 0 ? rng.pick(frames) : { fn: '<anonymous>', file: '<anonymous>', line: 0, col: 0 };
    const enemy: Enemy = {
      id: nextId++,
      trace: generated.trace,
      errorClass: generated.errorClass,
      origin: generated.origin,
      frame,
      x: rng.next(),
      y: 0,
      speed: speedForWave(),
      hp: 1,
      maxHp: 1,
      spawnedAt: time,
    };
    enemies.push(enemy);
    spawnCount++;
    if (spawnCount % spawnsPerWave === 0) wave++;
    return enemy;
  }

  /**
   * Advances the simulation by `dt` seconds:
   * - fires automatic spawns whenever `time >= nextSpawnAt`
   * - descends every enemy by `speed * dt`
   * - removes enemies that reach the baseline, recording breaches
   *
   * Returns the breach events caused by this tick (in breach order).
   */
  function tick(dt: number): BreachEvent[] {
    if (!(dt >= 0)) return [];
    time += dt;

    const events: BreachEvent[] = [];

    // Spawn cadence: fire as many spawns as the elapsed time allows.
    // The first spawn fires at t = 0 (nextSpawnAt starts at 0).
    while (time >= nextSpawnAt) {
      spawn();
      nextSpawnAt = time + intervalForWave();
    }

    // Descent + baseline breach.
    const survivors: Enemy[] = [];
    for (const enemy of enemies) {
      enemy.y += enemy.speed * dt;
      if (enemy.y >= baseline) {
        breaches++;
        events.push({ enemy, time, wave });
      } else {
        survivors.push(enemy);
      }
    }
    enemies = survivors;

    return events;
  }

  /** Damages an enemy; kills it (hp ≤ 0) and returns true when it dies. */
  function damage(id: number, amount = 1): boolean {
    const enemy = enemies.find((e) => e.id === id);
    if (!enemy) return false;
    enemy.hp -= amount;
    if (enemy.hp <= 0) {
      enemies = enemies.filter((e) => e.id !== id);
      kills++;
      return true;
    }
    return false;
  }

  /** Kills an enemy outright (convenience over `damage`). */
  function kill(id: number): boolean {
    return damage(id, Infinity);
  }

  /** Current state snapshot (enemies array is shared, not copied). */
  function state(): WaveState {
    return { seed, time, wave, enemies, breaches, kills, spawnCount, nextSpawnAt };
  }

  /** Current difficulty level (starting level + wave depth). */
  function level(): number {
    return baseLevel + wave - 1;
  }

  /** Restarts the simulation from t = 0 with the same seed. */
  function reset(): void {
    time = 0;
    wave = 1;
    enemies = [];
    breaches = 0;
    kills = 0;
    spawnCount = 0;
    nextId = 1;
    nextSpawnAt = 0;
    // Re-seed the RNG and generator so a reset replays identically.
    rng = createRng(seed);
    generator = createGenerator({
      seed: `${seed}::waves`,
      corpus: options.corpus ?? DEFAULT_CORPUS,
      level: Math.max(1, Math.floor(options.level ?? 1)),
    });
  }

  return {
    seed,
    spawn,
    level,
    tick,
    damage,
    kill,
    state,
    reset,
    /** Exposed for tests/debugging. */
    rng,
    generator,
  };
}

/** Wave handle type (inferred from `createWave`). */
export type Wave = ReturnType<typeof createWave>;