/**
 * Tests for the game reducer (step 10): `type`, `submit`, `tick`, `pause`
 * with invariants on hp/score/lives, plus a property test for monotonic
 * score across many seeds and action sequences.
 */

import { describe, expect, it } from 'vitest';
import {
  BREACH_DAMAGE,
  KILL_BONUS,
  createGame,
  type GameAction,
  type GameState,
} from '../src/core/reducer';

/** Types the whole target text (one char at a time) and submits. */
function typeAndSubmit(game: ReturnType<typeof createGame>): GameState {
  let s = game.state();
  const text = s.targetText ?? '';
  for (const ch of text) s = game.type(ch);
  return game.submit();
}

describe('createGame — initial state', () => {
  it('starts playing with full hp, lives and zero score', () => {
    const game = createGame({ seed: 'init' });
    const s = game.state();
    expect(s.status).toBe('playing');
    expect(s.hp).toBe(10);
    expect(s.maxHp).toBe(10);
    expect(s.lives).toBe(3);
    expect(s.score).toBe(0);
    expect(s.kills).toBe(0);
    expect(s.breaches).toBe(0);
    expect(s.time).toBe(0);
    expect(s.wave).toBe(1);
    expect(s.enemies).toHaveLength(0);
    expect(s.targetId).toBeNull();
    expect(s.targetText).toBeNull();
    expect(s.focus.charge).toBe(0);
  });

  it('honors custom lives/maxHp options', () => {
    const game = createGame({ seed: 'init', lives: 5, maxHp: 20 });
    const s = game.state();
    expect(s.lives).toBe(5);
    expect(s.maxHp).toBe(20);
    expect(s.hp).toBe(20);
  });
});

describe('tick — spawning, descent and breaches', () => {
  it('spawns enemies over time', () => {
    const game = createGame({ seed: 'spawn', spawnInterval: 1 });
    game.tick(1);
    expect(game.state().enemies.length).toBeGreaterThan(0);
    expect(game.state().time).toBe(1);
  });

  it('the first spawn fires at t = 0', () => {
    const game = createGame({ seed: 'firstspawn', spawnInterval: 1 });
    game.tick(0);
    // The t = 0 spawn becomes the default typing target, so the enemy is
    // still live (targeted, not killed).
    expect(game.state().enemies.length).toBe(1);
    expect(game.state().targetId).not.toBeNull();
  });

  it('a zero-dt tick still fires the t = 0 spawn', () => {
    const game = createGame({ seed: 'zerodt', spawnInterval: 1 });
    const s = game.tick(0);
    expect(s.time).toBe(0);
    expect(s.enemies).toHaveLength(1);
    expect(s.targetId).not.toBeNull();
  });

  it('breaches enemies that reach the baseline, costing hp', () => {
    const game = createGame({ seed: 'breach', spawnInterval: 1, maxHp: 10 });
    // Speed 0.05/s → an enemy breaches after ~20s.
    let s = game.state();
    while (s.breaches === 0) {
      s = game.tick(1);
    }
    expect(s.breaches).toBeGreaterThanOrEqual(1);
    // Multiple enemies can breach in the same tick; hp drops by one per
    // breach but never below 0 (a life is lost instead).
    expect(s.hp).toBeLessThanOrEqual(10 - BREACH_DAMAGE);
    expect(s.hp).toBeGreaterThanOrEqual(0);
    expect(s.lives).toBe(3);
  });

  it('loses a life when hp hits 0 and restores hp', () => {
    const game = createGame({ seed: 'life', spawnInterval: 0.4, maxHp: 2 });
    let s = game.state();
    while (s.lives === 3) s = game.tick(0.5);
    expect(s.lives).toBe(2);
    expect(s.hp).toBe(2); // restored
  });

  it('ends the game when lives run out', () => {
    const game = createGame({ seed: 'over', spawnInterval: 0.4, maxHp: 1, lives: 1 });
    let s = game.state();
    while (s.status === 'playing') s = game.tick(0.5);
    expect(s.status).toBe('over');
    expect(s.lives).toBe(0);
    expect(s.hp).toBe(0);
  });

  it('hp never goes negative', () => {
    const game = createGame({ seed: 'neghp', spawnInterval: 0.4, maxHp: 1, lives: 5 });
    let s = game.state();
    for (let i = 0; i < 60; i++) s = game.tick(0.5);
    expect(s.hp).toBeGreaterThanOrEqual(0);
  });
});

describe('type + submit — targeting, damage and kills', () => {
  it('auto-selects a target on the first keystroke', () => {
    const game = createGame({ seed: 'target', spawnInterval: 1 });
    game.tick(1);
    const s = game.type('a');
    expect(s.targetId).not.toBeNull();
    expect(s.targetText).not.toBeNull();
    expect(s.typed).toBe('a');
    expect(s.charsTyped).toBe(1);
  });

  it('counts errors when the wrong char is typed', () => {
    const game = createGame({ seed: 'errors', spawnInterval: 1 });
    game.tick(0);
    const s0 = game.state();
    const text = s0.targetText!;
    const wrong = text[0] === 'z' ? 'q' : 'z';
    const s = game.type(wrong);
    expect(s.errors).toBe(1);
    expect(s.typed).toBe('');
    expect(s.charsTyped).toBe(1);
  });

  it('submit is a no-op until the target text is complete', () => {
    const game = createGame({ seed: 'nosubmit', spawnInterval: 1 });
    game.tick(1);
    game.type('a');
    const s = game.submit();
    expect(s.kills).toBe(0);
    expect(s.score).toBe(0);
  });

  it('a perfect kill scores damage + kill bonus', () => {
    const game = createGame({ seed: 'kill', spawnInterval: 1, bugRatio: 0 });
    game.tick(0);
    const before = game.state();
    const text = before.targetText!;
    for (const ch of text) game.type(ch);
    const s = game.submit();
    expect(s.kills).toBe(1);
    // Perfect typing: damage = BASE_DAMAGE = 10, plus the flat kill bonus.
    expect(s.lastDamage).toBe(10);
    expect(s.lastFixBonus).toBe(0);
    expect(s.score).toBe(10 + KILL_BONUS);
    expect(s.targetId).toBeNull();
  });

  it('extra characters strictly reduce the kill score', () => {
    const clean = createGame({ seed: 'efficiency', spawnInterval: 1, bugRatio: 0 });
    const sloppy = createGame({ seed: 'efficiency', spawnInterval: 1, bugRatio: 0 });
    clean.tick(0);
    sloppy.tick(0);
    const text = clean.state().targetText!;
    for (const ch of text) clean.type(ch);
    const cleanScore = clean.submit().score;
    // Same target, but type it with 5 extra wrong keys first.
    for (let i = 0; i < 5; i++) sloppy.type(text[0] === 'z' ? 'q' : 'z');
    for (const ch of text) sloppy.type(ch);
    const sloppyScore = sloppy.submit().score;
    expect(sloppyScore).toBeLessThan(cleanScore);
  });

  it('bug enemies enter a fix phase and pay the Fix Bonus', () => {
    // Find a seed whose first spawned enemy is a bug enemy.
    let game = createGame({ seed: 'fix', spawnInterval: 1, bugRatio: 1 });
    game.tick(0);
    const enemyId = game.state().targetId;
    expect(enemyId).not.toBeNull();
    const fix = game.fixFor(enemyId!);
    expect(fix).toBeDefined();
    // Complete the frame phase.
    const frameText = game.state().targetText!;
    for (const ch of frameText) game.type(ch);
    let s = game.submit();
    expect(s.fixPhase).toBe(true);
    expect(s.kills).toBe(0);
    // Type the canonical fix and submit.
    for (const ch of fix!.fix) game.type(ch);
    s = game.submit();
    expect(s.kills).toBe(1);
    expect(s.lastFixBonus).toBeGreaterThan(0);
    expect(s.score).toBeGreaterThan(10 + KILL_BONUS);
  });

  it('a correct-but-longer fix edit earns no Fix Bonus', () => {
    let game = createGame({ seed: 'fixalt', spawnInterval: 1, bugRatio: 1 });
    game.tick(0);
    const fix = game.fixFor(game.state().targetId!)!;
    // A longer correct spelling: the canonical fix with a trailing space
    // is not correct; instead use an alternative when one exists, else a
    // longer-but-correct variant of the canonical fix.
    const longer = fix.alternatives?.find((a) => a.length > fix.fix.length);
    if (!longer) {
      // No longer alternative: submit the canonical fix (bonus) and verify
      // the bonus is awarded only for the exact canonical spelling.
      const frameText = game.state().targetText!;
      for (const ch of frameText) game.type(ch);
      game.submit();
      for (const ch of fix.fix + ' ') game.type(ch);
      const s = game.submit();
      // Trailing space makes it wrong → no kill, no bonus.
      expect(s.kills).toBe(0);
      expect(s.lastFixBonus).toBe(0);
    } else {
      const frameText = game.state().targetText!;
      for (const ch of frameText) game.type(ch);
      game.submit();
      for (const ch of longer) game.type(ch);
      const s = game.submit();
      expect(s.kills).toBe(1);
      expect(s.lastFixBonus).toBe(0);
    }
  });
});

describe('pause / resume', () => {
  it('pause freezes the simulation', () => {
    const game = createGame({ seed: 'pause', spawnInterval: 1 });
    game.tick(1);
    const paused = game.pause();
    expect(paused.status).toBe('paused');
    const after = game.tick(5);
    expect(after.time).toBe(paused.time);
    expect(after.enemies.length).toBe(paused.enemies.length);
  });

  it('type and submit are no-ops while paused', () => {
    const game = createGame({ seed: 'pausedit', spawnInterval: 1 });
    game.tick(1);
    game.type('a');
    const before = game.state();
    game.pause();
    const s = game.type('b');
    expect(s.typed).toBe(before.typed);
    expect(s.charsTyped).toBe(before.charsTyped);
    const s2 = game.submit();
    expect(s2.kills).toBe(before.kills);
  });

  it('pause toggles back to playing', () => {
    const game = createGame({ seed: 'toggle' });
    expect(game.pause().status).toBe('paused');
    expect(game.pause().status).toBe('playing');
  });

  it('resume unpauses; pause is a no-op when over', () => {
    const game = createGame({ seed: 'overpause', spawnInterval: 0.4, maxHp: 1, lives: 1 });
    let s = game.state();
    while (s.status === 'playing') s = game.tick(0.5);
    expect(s.status).toBe('over');
    expect(game.pause().status).toBe('over');
    expect(game.resume().status).toBe('over');
  });

  it('tick after resume advances time again', () => {
    const game = createGame({ seed: 'resumetick', spawnInterval: 1 });
    game.tick(1);
    game.pause();
    game.resume();
    const s = game.tick(1);
    expect(s.time).toBe(2);
  });
});

describe('reset', () => {
  it('restores a fresh state with the same seed', () => {
    const game = createGame({ seed: 'reset', spawnInterval: 1 });
    game.tick(3);
    game.type('a');
    const fresh = game.reset();
    expect(fresh.time).toBe(0);
    expect(fresh.score).toBe(0);
    expect(fresh.hp).toBe(10);
    expect(fresh.lives).toBe(3);
    expect(fresh.kills).toBe(0);
    expect(fresh.breaches).toBe(0);
    expect(fresh.enemies).toHaveLength(0);
    expect(fresh.targetId).toBeNull();
    expect(fresh.status).toBe('playing');
    expect(fresh.seed).toBe('reset');
  });

  it('a reset run replays identically to a fresh run', () => {
    const a = createGame({ seed: 'replay', spawnInterval: 1 });
    const b = createGame({ seed: 'replay', spawnInterval: 1 });
    for (const g of [a, b]) {
      g.tick(1);
      g.tick(1);
      g.tick(1);
    }
    a.reset();
    // Replay the same action sequence on the reset run.
    a.tick(1);
    a.tick(1);
    a.tick(1);
    const sa = a.state();
    const sb = b.state();
    expect(sa.enemies).toEqual(sb.enemies);
    expect(sa.time).toBe(sb.time);
    expect(sa.wave).toBe(sb.wave);
  });

  it('a reset run replays identically even after breaches', () => {
    const a = createGame({ seed: 'replay2', spawnInterval: 1, maxHp: 100 });
    const b = createGame({ seed: 'replay2', spawnInterval: 1, maxHp: 100 });
    for (const g of [a, b]) {
      // Long enough for several breaches (speed 0.05/s → ~20s to baseline).
      for (let i = 0; i < 25; i++) g.tick(1);
    }
    expect(a.state().breaches).toBeGreaterThan(0);
    a.reset();
    // Replay the same action sequence on the reset run.
    for (let i = 0; i < 25; i++) a.tick(1);
    const sa = a.state();
    const sb = b.state();
    expect(sa.enemies).toEqual(sb.enemies);
    expect(sa.time).toBe(sb.time);
    expect(sa.wave).toBe(sb.wave);
  });
});

describe('invariants', () => {
  /** Runs a scripted session and checks invariants after every action. */
  function runSession(seed: string, actions: GameAction[]): GameState[] {
    const game = createGame({ seed, spawnInterval: 0.8, maxHp: 6, lives: 3 });
    const snapshots: GameState[] = [game.state()];
    for (const action of actions) {
      const s = game.reduce(action);
      snapshots.push(s);
      // hp invariant
      expect(s.hp).toBeGreaterThanOrEqual(0);
      expect(s.hp).toBeLessThanOrEqual(s.maxHp);
      // lives invariant
      expect(s.lives).toBeGreaterThanOrEqual(0);
      expect(s.lives).toBeLessThanOrEqual(3);
      // score invariant
      expect(s.score).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(s.score)).toBe(true);
      // time/wave never decrease
      const prev = snapshots[snapshots.length - 2];
      expect(s.time).toBeGreaterThanOrEqual(prev.time);
      expect(s.wave).toBeGreaterThanOrEqual(prev.wave);
      // status transitions
      if (prev.status === 'over') expect(s.status).toBe('over');
    }
    return snapshots;
  }

  const CHARS = 'at .()/:0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';

  it('hp/lives/score invariants hold across a mixed session', () => {
    const actions: GameAction[] = [];
    // Deterministic pseudo-script: ticks, types, submits, pauses.
    let h = 12345;
    const rand = () => {
      h = (h * 1103515245 + 12345) & 0x7fffffff;
      return h / 0x7fffffff;
    };
    for (let i = 0; i < 300; i++) {
      const r = rand();
      if (r < 0.5) actions.push({ type: 'tick', dt: 0.5 });
      else if (r < 0.9) actions.push({ type: 'type', char: CHARS[Math.floor(rand() * CHARS.length)] });
      else if (r < 0.97) actions.push({ type: 'submit' });
      else actions.push({ type: 'pause' });
    }
    const snapshots = runSession('invariants', actions);
    // Monotonic score across the whole session.
    for (let i = 1; i < snapshots.length; i++) {
      expect(snapshots[i].score).toBeGreaterThanOrEqual(snapshots[i - 1].score);
    }
    // The session should have exercised kills and breaches.
    const last = snapshots[snapshots.length - 1];
    expect(last.kills + last.breaches).toBeGreaterThan(0);
  });

  it('score is monotonically non-decreasing (property test, 5 seeds)', () => {
    for (const seed of ['mono-1', 'mono-2', 'mono-3', 'mono-4', 'mono-5']) {
      const game = createGame({ seed, spawnInterval: 0.7, maxHp: 12, lives: 5, bugRatio: 0 });
      let prev = game.state();
      let rngState = 7;
      const rand = () => {
        rngState = (rngState * 1103515245 + 12345) & 0x7fffffff;
        return rngState / 0x7fffffff;
      };
      for (let i = 0; i < 400; i++) {
        const r = rand();
        let s: GameState;
        if (r < 0.45) s = game.tick(0.4);
        else if (r < 0.85) {
          // Type the whole target text (one action) so the session
          // actually exercises kills, not just error spam.
          if (!game.state().targetText) game.type('a');
          const text = game.state().targetText;
          if (text) {
            for (const ch of text) game.type(ch);
            s = game.submit();
          } else {
            s = game.state();
          }
        } else {
          const st = game.state();
          s = st.targetText && st.typed === st.targetText ? game.submit() : st;
        }
        expect(s.score).toBeGreaterThanOrEqual(prev.score);
        expect(s.hp).toBeGreaterThanOrEqual(0);
        expect(s.hp).toBeLessThanOrEqual(s.maxHp);
        expect(s.lives).toBeGreaterThanOrEqual(0);
        expect(s.lives).toBeLessThanOrEqual(5);
        prev = s;
        if (s.status === 'over') break;
      }
      expect(prev.score).toBeGreaterThan(0); // the session scored something
    }
  });

  it('determinism: same seed + same actions → identical states', () => {
    const actions: GameAction[] = [];
    for (let i = 0; i < 60; i++) {
      actions.push({ type: 'tick', dt: 0.5 });
      actions.push({ type: 'type', char: 'a' });
      actions.push({ type: 'submit' });
    }
    const a = createGame({ seed: 'determinism', spawnInterval: 0.8 });
    const b = createGame({ seed: 'determinism', spawnInterval: 0.8 });
    for (const action of actions) {
      const sa = a.reduce(action);
      const sb = b.reduce(action);
      expect(sa).toEqual(sb);
    }
  });
});