/**
 * Game reducer (pure core — no DOM, no canvas).
 *
 * The whole game is a reducer over state: every action (`type`, `submit`,
 * `tick`, `pause`, `resume`, `reset`) produces a fresh `GameState` snapshot.
 * The reducer composes the pure modules built in earlier steps:
 *
 *   - `createWave`      — seeded spawn cadence, descent, breaches;
 *   - `createFocusMeter`— sustained-typing Overclock bursts;
 *   - `computeDamage`   — keystroke-efficiency damage;
 *   - `detectFixBonus`  — minimal-fix detection for `bug` enemies.
 *
 * Invariants (asserted by tests/reducer.test.ts):
 *   - `hp` is always within [0, maxHp];
 *   - `lives` is always within [0, initialLives];
 *   - `score` is monotonically non-decreasing (never decreases);
 *   - `time` and `wave` never decrease;
 *   - `status` only moves playing → paused → playing and playing → over;
 *   - while paused or over, `type`/`submit`/`tick` are no-ops;
 *   - the same seed + the same action sequence yields identical states.
 */

import type { Corpus } from './corpus';
import { DEFAULT_CORPUS } from './corpus';
import { computeDamage } from './damage';
import { detectFixBonus, DEFAULT_FIXES, type Fix, type FocusOptions } from './fix';
import { createFocusMeter, OVERCLOCK_MULTIPLIER, type FocusMeter, type FocusState } from './focus';
import { createRng } from './rng';
import { formatFrame } from './trace';
import { createWave, type Enemy, type Wave } from './wave';

/** Re-exported so tests can import everything from one module. */
export type { FocusOptions };

/** Lifecycle status of a game run. */
export type GameStatus = 'playing' | 'paused' | 'over';

/** Snapshot of the whole game. Produced by every action; never mutated. */
export interface GameState {
  /** The seed this run was created from. */
  seed: string;
  /** Lifecycle status. */
  status: GameStatus;
  /** Wave time in seconds (never decreases). */
  time: number;
  /** Current wave number (never decreases). */
  wave: number;
  /** Current hit points, within [0, maxHp]. */
  hp: number;
  /** Maximum hit points (restored on a life lost). */
  maxHp: number;
  /** Remaining lives, within [0, initialLives]. */
  lives: number;
  /** Score — monotonically non-decreasing. */
  score: number;
  /** Enemies killed so far. */
  kills: number;
  /** Enemies that breached the baseline so far. */
  breaches: number;
  /** Live enemies (shallow copies; sorted by spawn order). */
  enemies: Enemy[];
  /** Id of the enemy currently being typed, or null. */
  targetId: number | null;
  /** The canonical string the player is typing (frame or fix line), or null. */
  targetText: string | null;
  /** Keystrokes typed so far against the current target. */
  typed: string;
  /** Total keystrokes spent on the current target (including errors). */
  charsTyped: number;
  /** Error keystrokes made on the current target. */
  errors: number;
  /** True while the target is a `bug` enemy in its fix phase. */
  fixPhase: boolean;
  /** Damage pending on a bug enemy (applied when the fix is submitted). */
  pendingDamage: number;
  /** Damage awarded by the most recent kill (0 otherwise). */
  lastDamage: number;
  /** Fix Bonus points awarded by the most recent kill (0 otherwise). */
  lastFixBonus: number;
  /** Focus/Overclock meter snapshot. */
  focus: FocusState;
}

/** An action fed to the reducer. */
export type GameAction =
  /** Types one character against the current target (auto-selects one). */
  | { type: 'type'; char: string }
  /** Submits the typed string; kills the target when it matches exactly. */
  | { type: 'submit' }
  /** Advances the simulation by `dt` seconds (spawns, descent, breaches). */
  | { type: 'tick'; dt: number }
  /** Toggles pause (playing ↔ paused; no-op when over). */
  | { type: 'pause' }
  /** Resumes from pause. */
  | { type: 'resume' }
  /** Restarts the run from t = 0 with the same seed. */
  | { type: 'reset' };

/** Options for `createGame`. */
export interface GameOptions {
  /** Seed string (or number) for reproducibility. */
  seed?: string | number;
  /** Starting lives (default 3, clamped to ≥ 1). */
  lives?: number;
  /** Starting/max hit points (default 10, clamped to ≥ 1). */
  maxHp?: number;
  /** Corpus to sample enemy traces from. Defaults to the bundled corpus. */
  corpus?: Corpus;
  /** Base spawn interval in seconds (passed to the wave spawner). */
  spawnInterval?: number;
  /** Starting difficulty level (passed to the wave spawner). */
  level?: number;
  /** Probability that a spawned enemy is a `bug` enemy (default 0.3). */
  bugRatio?: number;
  /** Focus meter options (threshold, decay, etc.). */
  focusOptions?: FocusOptions;
}

/** HP lost per baseline breach. */
export const BREACH_DAMAGE = 1;
/** Flat score bonus per kill, on top of the damage-based score. */
export const KILL_BONUS = 5;
/** Default probability that a spawned enemy carries a minimal fix. */
export const DEFAULT_BUG_RATIO = 0.3;

/** The game handle returned by `createGame`. */
export interface Game {
  /** The seed this run was created from. */
  readonly seed: string;
  /** Current state snapshot. */
  state(): GameState;
  /** Feeds one action and returns the new state snapshot. */
  reduce(action: GameAction): GameState;
  /** Convenience: `{ type: 'type', char }`. */
  type(char: string): GameState;
  /** Convenience: `{ type: 'submit' }`. */
  submit(): GameState;
  /** Convenience: `{ type: 'tick', dt }`. */
  tick(dt: number): GameState;
  /** Convenience: `{ type: 'pause' }`. */
  pause(): GameState;
  /** Convenience: `{ type: 'resume' }`. */
  resume(): GameState;
  /** Convenience: `{ type: 'reset' }`. */
  reset(): GameState;
  /** The Fix carried by an enemy, if it is a `bug` enemy. */
  fixFor(enemyId: number): Fix | undefined;
}

/**
 * Creates a game reducer over the seeded wave spawner, focus meter,
 * damage math and minimal-fix detection.
 *
 * Deterministic: the same seed and the same action sequence always produce
 * identical states, so runs are reproducible and testable.
 */
export function createGame(options: GameOptions = {}): Game {
  const seed = String(options.seed ?? 'siege');
  const maxHp = Math.max(1, Math.floor(options.maxHp ?? 10));
  const initialLives = Math.max(1, Math.floor(options.lives ?? 3));
  const bugRatio = Math.min(1, Math.max(0, options.bugRatio ?? DEFAULT_BUG_RATIO));

  const wave: Wave = createWave({
    seed,
    corpus: options.corpus ?? DEFAULT_CORPUS,
    spawnInterval: options.spawnInterval,
    level: options.level,
  });
  const focus: FocusMeter = createFocusMeter(options.focusOptions);

  // Deterministic assignment of fixes to `bug` enemies: every newly spawned
  // enemy is checked in spawn order against a forked RNG. The RNG is a
  // mutable binding so `reset()` can re-seed it and replay identically.
  let bugRng = createRng(`${seed}::bugs`);
  const fixes = new Map<number, Fix>();
  const seenIds = new Set<number>();
  // Enemies killed by a breach (they leave the wave but keep their fix).
  const breachedIds = new Set<number>();

  // Mutable reducer internals (exposed only through snapshots).
  let status: GameStatus = 'playing';
  let hp = maxHp;
  let lives = initialLives;
  let score = 0;
  let kills = 0;
  let breaches = 0;
  let targetId: number | null = null;
  let typed = '';
  let charsTyped = 0;
  let errors = 0;
  let fixPhase = false;
  let pendingDamage = 0;
  let lastDamage = 0;
  let lastFixBonus = 0;

  /** Assigns fixes to any enemies spawned since the last call. */
  function assignFixes(): void {
    for (const enemy of wave.state().enemies) {
      if (seenIds.has(enemy.id)) continue;
      seenIds.add(enemy.id);
      if (bugRng.chance(bugRatio)) {
        fixes.set(enemy.id, DEFAULT_FIXES[bugRng.int(DEFAULT_FIXES.length)]);
      }
    }
  }

  /**
   * Assigns fixes to enemies that have already left the wave (breached).
   * Called before `wave.tick` so the RNG consumption order matches the
   * spawn order exactly — keeping reset replays identical to fresh runs.
   */
  function assignBreachedFixes(): void {
    for (const id of breachedIds) {
      if (seenIds.has(id)) continue;
      seenIds.add(id);
      if (bugRng.chance(bugRatio)) {
        fixes.set(id, DEFAULT_FIXES[bugRng.int(DEFAULT_FIXES.length)]);
      }
    }
  }

  function findTarget(): Enemy | undefined {
    if (targetId === null) return undefined;
    return wave.state().enemies.find((e) => e.id === targetId);
  }

  /**
   * Ensures a typing target exists, spawning one at t = 0 if needed.
   * The wave spawner fires its first spawn at t = 0, so a game that has
   * never ticked still has a target to type at. The spawned enemy becomes
   * the current target so subsequent lookups find it.
   */
  function ensureTarget(): Enemy | null {
    let enemy = findTarget() ?? null;
    if (!enemy) {
      // Prefer an existing live enemy over spawning a new one.
      const enemies = wave.state().enemies;
      if (enemies.length > 0) {
        enemy = enemies[0];
        targetId = enemy.id;
        return enemy;
      }
      assignFixes();
      const spawned = wave.spawn();
      assignFixes();
      if (spawned) {
        targetId = spawned.id;
        enemy = spawned;
      }
    }
    return enemy;
  }

  /**
   * The canonical string the current target is typing.
   * `targetTextOf` is only called for enemies that are still live, so it
   * never needs to materialize a target.
   */
  function targetTextOf(enemy: Enemy): string {
    if (fixPhase) {
      const fix = fixes.get(enemy.id);
      if (fix) return fix.fix;
    }
    return formatFrame(enemy.frame);
  }



  /** Picks the enemy closest to the baseline, preferring one starting with `char`. */
  function pickTarget(char: string): Enemy | null {
    const enemies = wave.state().enemies;
    if (enemies.length === 0) return null;
    const byProximity = [...enemies].sort((a, b) => b.y - a.y || a.id - b.id);
    const match = byProximity.find((e) => targetTextOf(e).startsWith(char));
    return match ?? byProximity[0];
  }

  /** Clears the current typing target. */
  function clearTarget(): void {
    targetId = null;
    typed = '';
    charsTyped = 0;
    errors = 0;
    fixPhase = false;
    pendingDamage = 0;
  }

  /** Kills the current target, awarding damage + kill bonus (+ fix bonus). */
  function killTarget(): void {
    const enemy = findTarget();
    if (!enemy) return;
    const multiplier = focus.state().overclocked ? OVERCLOCK_MULTIPLIER : 1;
    const damage = Math.max(1, Math.round(pendingDamage * multiplier));
    wave.kill(enemy.id);
    kills++;
    lastDamage = damage;
    score += damage + KILL_BONUS + lastFixBonus;
    clearTarget();
  }

  function doType(char: string): GameState {
    if (status !== 'playing') return state();
    if (targetId === null || !findTarget()) {
      ensureTarget();
      const picked = pickTarget(char);
      targetId = picked ? picked.id : null;
      typed = '';
      charsTyped = 0;
      errors = 0;
      fixPhase = false;
      pendingDamage = 0;
    }
    const enemy = findTarget();
    if (!enemy) return state();
    const text = targetTextOf(enemy);
    // Typing beyond the target length is allowed: the extra keystrokes
    // are recorded in `typed` (so a longer-but-correct edit is rejected
    // at submit time) and counted as errors. A wrong char within the
    // target length is an error and does not advance `typed`.
    const correct = typed.length < text.length && char === text[typed.length];
    focus.key(correct);
    charsTyped++;
    if (correct) {
      typed += char;
    } else {
      if (typed.length >= text.length) typed += char;
      errors++;
    }
    // Overclock fires automatically the moment the meter is ready.
    if (focus.state().ready) focus.fire();
    return state();
  }

  function doSubmit(): GameState {
    if (status !== 'playing') return state();
    const enemy = findTarget() ?? ensureTarget();
    if (!enemy) return state();
    const text = targetTextOf(enemy);
    if (typed !== text) return state(); // incomplete submit is a no-op
    if (!fixPhase) {
      // Frame phase complete: bank the damage. Bug enemies continue into
      // their fix phase; plain enemies die immediately.
      pendingDamage = computeDamage(enemy.frame, charsTyped, errors);
      const fix = fixes.get(enemy.id);
      if (fix) {
        fixPhase = true;
        typed = '';
        charsTyped = 0;
        errors = 0;
        return state();
      }
      lastFixBonus = 0;
      killTarget();
      return state();
    }
    // Fix phase: award the Fix Bonus only for the shortest correct edit.
    const fix = fixes.get(enemy.id);
    const result = fix
      ? detectFixBonus(typed, fix)
      : { bonus: false, correct: false, minimal: false, points: 0 };
    if (!result.correct) return state(); // wrong edit: keep typing
    lastFixBonus = result.points;
    killTarget();
    return state();
  }

  function doTick(dt: number): GameState {
    if (status !== 'playing') return state();
    // The wave spawner fires its first spawn at t = 0 (nextSpawnAt starts
    // at 0), so a zero-dt tick still spawns — mirror that here so the
    // fix-assignment RNG stays in spawn order.
    assignFixes();
    const events = wave.tick(dt);
    // Assign fixes to any enemies spawned during this tick.
    assignFixes();
    // The t = 0 spawn (if any) becomes the default typing target.
    if (targetId === null) {
      const first = wave.state().enemies[0];
      if (first) targetId = first.id;
    }
    focus.tick(dt);
    for (const event of events) {
      breaches++;
      breachedIds.add(event.enemy.id);
      // Assign the breaching enemy's fix now, so the RNG consumption order
      // matches the spawn order exactly — reset replays stay identical.
      if (!seenIds.has(event.enemy.id)) {
        seenIds.add(event.enemy.id);
        if (bugRng.chance(bugRatio)) {
          fixes.set(event.enemy.id, DEFAULT_FIXES[bugRng.int(DEFAULT_FIXES.length)]);
        }
      }
      if (targetId === event.enemy.id) clearTarget();
      hp -= BREACH_DAMAGE;
      if (hp <= 0) {
        lives--;
        hp = lives <= 0 ? 0 : maxHp;
        if (lives <= 0) status = 'over';
      }
    }
    return state();
  }

  function doPause(): GameState {
    if (status === 'playing') status = 'paused';
    else if (status === 'paused') status = 'playing';
    return state();
  }

  function doResume(): GameState {
    if (status === 'paused') status = 'playing';
    return state();
  }

  function doReset(): GameState {
    wave.reset();
    focus.reset();
    bugRng = createRng(`${seed}::bugs`);
    fixes.clear();
    seenIds.clear();
    breachedIds.clear();
    status = 'playing';
    hp = maxHp;
    lives = initialLives;
    score = 0;
    kills = 0;
    breaches = 0;
    lastDamage = 0;
    lastFixBonus = 0;
    clearTarget();
    return state();
  }

  function state(): GameState {
    const ws = wave.state();
    // Read-only snapshot: never materialize a target. The t = 0 spawn is
    // materialized by `type`/`submit` actions instead.
    const target = findTarget();
    return {
      seed,
      status,
      time: ws.time,
      wave: ws.wave,
      hp,
      maxHp,
      lives,
      score,
      kills,
      breaches,
      enemies: ws.enemies.map((e) => ({ ...e })),
      targetId: target ? target.id : null,
      targetText: target ? targetTextOf(target) : null,
      typed,
      charsTyped,
      errors,
      fixPhase,
      pendingDamage,
      lastDamage,
      lastFixBonus,
      focus: focus.state(),
    };
  }

  function reduce(action: GameAction): GameState {
    switch (action.type) {
      case 'type':
        return doType(action.char);
      case 'submit':
        return doSubmit();
      case 'tick':
        return doTick(action.dt);
      case 'pause':
        return doPause();
      case 'resume':
        return doResume();
      case 'reset':
        return doReset();
    }
  }

  return {
    seed,
    state,
    reduce,
    type: doType,
    submit: doSubmit,
    tick: doTick,
    pause: doPause,
    resume: doResume,
    reset: doReset,
    fixFor: (enemyId: number) => fixes.get(enemyId),
  };
}