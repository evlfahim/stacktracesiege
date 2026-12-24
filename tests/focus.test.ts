import { describe, expect, it } from 'vitest';
import {
  CHARGE_PER_CORRECT_KEY,
  CHARGE_PER_ERROR,
  CHARGE_THRESHOLD,
  DECAY_PER_SECOND,
  MIN_WORD_LENGTH,
  OVERCLOCK_DURATION,
  createFocusMeter,
  type FocusMeter,
} from '../src/core/focus';
import { createWave } from '../src/core/wave';
import { formatFrame } from '../src/core/trace';

/** Types a word (all correct) and completes it. */
function typeWord(meter: FocusMeter, word: string): void {
  for (const ch of word) meter.key(true);
  meter.word();
}

/** Types a word with `errors` errors sprinkled in (each error then corrected). */
function typeWordWithErrors(meter: FocusMeter, word: string, errors: number): void {
  let left = errors;
  for (const ch of word) {
    if (left > 0) {
      meter.key(false); // wrong key
      meter.key(true); // corrected
      left--;
    }
    meter.key(true);
  }
  meter.word();
}

describe('focus meter basics', () => {
  it('charges on correct keystrokes and drains on errors', () => {
    const meter = createFocusMeter();
    meter.key(true);
    expect(meter.state().charge).toBe(CHARGE_PER_CORRECT_KEY);
    meter.key(false);
    expect(meter.state().charge).toBe(0); // 1 - 2 clamped at 0
    expect(meter.state().errors).toBe(1);
  });

  it('clamps charge to the threshold and reports ready', () => {
    const meter = createFocusMeter();
    for (let i = 0; i < CHARGE_THRESHOLD + 10; i++) meter.key(true);
    const s = meter.state();
    expect(s.charge).toBe(CHARGE_THRESHOLD);
    expect(s.ready).toBe(true);
  });

  it('decays while idle and never goes negative', () => {
    const meter = createFocusMeter();
    for (let i = 0; i < 10; i++) meter.key(true);
    meter.tick(1);
    expect(meter.state().charge).toBeCloseTo(10 - DECAY_PER_SECOND);
    meter.tick(100);
    expect(meter.state().charge).toBe(0);
    meter.tick(-1); // negative dt is a no-op
    expect(meter.state().charge).toBe(0);
  });

  it('fires exactly once at threshold, resets charge, records history', () => {
    const meter = createFocusMeter();
    for (let i = 0; i < CHARGE_THRESHOLD; i++) meter.key(true);
    expect(meter.state().ready).toBe(true);
    const event = meter.fire();
    expect(event).not.toBeNull();
    expect(event!.index).toBe(1);
    expect(event!.charge).toBe(CHARGE_THRESHOLD);
    expect(meter.state().charge).toBe(0);
    expect(meter.state().bursts).toBe(1);
    expect(meter.state().history).toHaveLength(1);
    // Second fire without recharging: null.
    expect(meter.fire()).toBeNull();
  });

  it('does not fire below threshold', () => {
    const meter = createFocusMeter();
    for (let i = 0; i < CHARGE_THRESHOLD - 1; i++) meter.key(true);
    expect(meter.fire()).toBeNull();
    expect(meter.state().bursts).toBe(0);
  });

  it('tracks overclock duration and expiry', () => {
    const meter = createFocusMeter();
    for (let i = 0; i < CHARGE_THRESHOLD; i++) meter.key(true);
    meter.fire();
    expect(meter.state().overclocked).toBe(true);
    expect(meter.state().overclockRemaining).toBe(OVERCLOCK_DURATION);
    meter.tick(OVERCLOCK_DURATION / 2);
    expect(meter.state().overclocked).toBe(true);
    meter.tick(OVERCLOCK_DURATION / 2 + 0.001);
    expect(meter.state().overclocked).toBe(false);
    expect(meter.state().overclockRemaining).toBe(0);
  });

  it('reset() clears everything', () => {
    const meter = createFocusMeter();
    typeWord(meter, 'render');
    for (let i = 0; i < CHARGE_THRESHOLD; i++) meter.key(true);
    meter.fire();
    meter.reset();
    const s = meter.state();
    expect(s.charge).toBe(0);
    expect(s.correctKeystrokes).toBe(0);
    expect(s.errors).toBe(0);
    expect(s.words).toBe(0);
    expect(s.wordCharge).toBe(0);
    expect(s.bursts).toBe(0);
    expect(s.history).toHaveLength(0);
    expect(s.overclocked).toBe(false);
  });

  it('honors custom options', () => {
    const meter = createFocusMeter({
      chargePerCorrectKey: 2,
      chargePerError: 4,
      threshold: 10,
      decayPerSecond: 0,
      minWordLength: 3,
    });
    meter.key(true);
    expect(meter.state().charge).toBe(2);
    meter.key(false);
    expect(meter.state().charge).toBe(0); // 2 - 4 clamped
    meter.word(); // close the word boundary so 'ab' starts a clean word
    typeWord(meter, 'ab'); // short word (2 < 3): banks its 4 charge
    // charge before the word was 0 (error clamped it); the word added 4 live,
    // banking subtracts exactly those 4 → back to 0.
    expect(meter.state().charge).toBe(0);
    // wordCharge records earned charge: 2 from the standalone correct key
    // (a 1-char short word, banked by the word() above) + 4 from 'ab'.
    expect(meter.state().wordCharge).toBe(6);
    for (let i = 0; i < 5; i++) meter.key(true); // 10 = threshold
    meter.word(); // close the word boundary so 'cd' starts a clean word
    expect(meter.state().ready).toBe(true);
    // The banked short-word charge must not be clawed back by a later
    // short word: complete 'cd' (2 chars) — charge stays at threshold.
    typeWord(meter, 'cd');
    expect(meter.state().charge).toBe(10);
    expect(meter.state().wordCharge).toBe(10); // 6 + 4 from 'cd' (2 keys × 2) (2 keys × 2)
  });

  it('a short word typed while the meter is clamped at threshold banks cleanly', () => {
    const meter = createFocusMeter({ threshold: 10 });
    for (let i = 0; i < 10; i++) meter.key(true); // charge = 10 (threshold)
    meter.word(); // close the word boundary so 'ab' starts a clean word
    typeWord(meter, 'ab'); // 2 chars: banks 2, live charge unchanged
    expect(meter.state().charge).toBe(10);
    expect(meter.state().wordCharge).toBe(2);
    expect(meter.state().ready).toBe(true);
  });
});

describe('isolated-word rule', () => {
  it('a single isolated short word never fires a burst', () => {
    const meter = createFocusMeter();
    // 'tick' is 4 chars — shorter than MIN_WORD_LENGTH.
    typeWord(meter, 'tick');
    expect(meter.state().charge).toBe(0); // banked, not counted
    expect(meter.state().wordCharge).toBe(4);
    expect(meter.state().ready).toBe(false);
    expect(meter.fire()).toBeNull();
  });

  it('a single isolated long word CAN fire (>= MIN_WORD_LENGTH)', () => {
    const meter = createFocusMeter();
    typeWord(meter, 'computeDamage'); // 13 chars >= 6
    expect(meter.state().charge).toBe(13);
    expect(meter.state().wordCharge).toBe(0); // not banked
    expect(meter.state().ready).toBe(false); // 13 < 40
    expect(meter.fire()).toBeNull();
  });

  it('partial typing of a short word counts toward the threshold', () => {
    const meter = createFocusMeter();
    // Type only the first 3 chars of a short word (no word() yet).
    for (let i = 0; i < 3; i++) meter.key(true);
    expect(meter.state().charge).toBe(3);
    // Completing the word banks those 3 chars away.
    meter.key(true);
    meter.word();
    expect(meter.state().charge).toBe(0);
    expect(meter.state().wordCharge).toBe(4);
  });

  it('sustained typing across many words fires; one word alone does not', () => {
    const meter = createFocusMeter();
    const words = ['tick', 'walk', 'flush', 'spawn', 'mount', 'render', 'reduce', 'expand'];
    // Lengths: 4, 4, 5, 5, 5, 6, 6, 6 — the first five are short (< 6),
    // the last three are long (>= 6) and keep their charge live.
    // Type every word except the last three, then check readiness.
    for (const w of words.slice(0, -3)) typeWord(meter, w);
    // 5 short words (4+4+5+5+5 = 23 chars) bank their charge at completion:
    // live charge is 0 and 23 sits in wordCharge. Not ready.
    expect(meter.state().charge).toBe(0);
    expect(meter.state().wordCharge).toBe(23);
    expect(meter.state().ready).toBe(false);
    // Finish the last three words ('render', 'reduce', 'expand' — 6 chars
    // each, long): their 18 charge stays live. Still not ready.
    for (const w of words.slice(-3)) {
      for (const ch of w) meter.key(true);
      meter.word();
    }
    expect(meter.state().charge).toBe(18);
    expect(meter.state().wordCharge).toBe(23);
    expect(meter.state().ready).toBe(false);
    expect(meter.fire()).toBeNull();
    // Sustained typing past the word boundary: 22 more correct keystrokes
    // push the meter to the threshold → ready → burst.
    for (let i = 0; i < 22; i++) meter.key(true);
    expect(meter.state().ready).toBe(true);
    const event = meter.fire();
    expect(event).not.toBeNull();
    expect(event!.words).toBe(8);
    // A short word completed afterwards must not claw the charge back:
    // recharge to 10, then complete 'tick' — its 4 charge banks away and
    // the meter returns to exactly 10 (never below the pre-word value).
    for (let i = 0; i < 10; i++) meter.key(true);
    meter.word(); // close the word boundary so 'tick' starts a clean word
    expect(meter.state().charge).toBe(10);
    typeWord(meter, 'tick');
    expect(meter.state().charge).toBe(10);
    expect(meter.state().wordCharge).toBe(27); // 23 + 4 from 'tick'
  });
});

describe('overclock across 5 seeds', () => {
  const SEEDS = ['siege-alpha', 'siege-beta', 'siege-gamma', 'siege-delta', 'siege-epsilon'];

  /**
   * Simulates a player over one wave: types every spawned enemy's frame
   * (with occasional errors), ticking time between spawns. Returns the
   * number of bursts fired and whether any burst came from a single word.
   */
  function playSeed(seed: string): { bursts: number; singleWordBursts: number; words: number } {
    const wave = createWave({ seed, spawnInterval: 1, speed: 0.05 });
    const meter = createFocusMeter();
    const rngErrors = createFocusMeter({ threshold: 1 }); // unused; keep simple below

    let typedSinceBurst = 0; // correct keystrokes since last burst
    let wordsSinceBurst = 0;
    let singleWordBursts = 0;
    let lastBurstCharge = 0; // charge the burst consumed

    wave.tick(0); // first spawn at t = 0
    let t = 0;
    const dt = 1 / 60;
    let guard = 0;
    while (t < 60 && guard < 60 * 60 * 2) {
      guard++;
      wave.tick(dt);
      t += dt;

      // Type the first live enemy's frame character by character.
      const enemies = wave.state().enemies;
      if (enemies.length === 0) continue;
      const enemy = enemies[0];
      const target = formatFrame(enemy.frame);
      for (let i = 0; i < target.length; i++) {
        // Deterministic "player error": every 17th keystroke is wrong first.
        if ((i + enemy.id) % 17 === 0) meter.key(false);
        meter.key(true);
        typedSinceBurst++;
      }
      meter.word();
      wordsSinceBurst++;

      // Fire whenever ready (the player overclocks as soon as possible).
      while (meter.state().ready) {
        const event = meter.fire();
        if (!event) break;
        // A burst "came from one isolated word" only if the meter reached
        // the threshold on that word's keystrokes alone — i.e. the burst
        // consumed no charge banked before the word started.
        if (wordsSinceBurst <= 1 && event.charge - lastBurstCharge >= MIN_WORD_LENGTH) {
          singleWordBursts++;
        }
        lastBurstCharge = event.charge;
        typedSinceBurst = 0;
        wordsSinceBurst = 0;
      }
    }

    const s = meter.state();
    expect(s.correctKeystrokes).toBeGreaterThan(0);
    void rngErrors;
    return { bursts: s.bursts, singleWordBursts, words: s.words };
  }

  it('every seed fires at least one overclock burst', () => {
    for (const seed of SEEDS) {
      const result = playSeed(seed);
      expect(result.bursts, `seed ${seed} fired no bursts`).toBeGreaterThanOrEqual(1);
    }
  });

  it('no seed fires a burst from a single isolated word', () => {
    for (const seed of SEEDS) {
      const result = playSeed(seed);
      expect(result.singleWordBursts, `seed ${seed} fired from one word`).toBe(0);
    }
  });

  it('burst counts are deterministic per seed', () => {
    for (const seed of SEEDS) {
      expect(playSeed(seed).bursts).toBe(playSeed(seed).bursts);
    }
  });

  it('errors slow the meter: a sloppy player fires fewer bursts', () => {
    // Same wave, two players: clean vs error-heavy.
    function play(seed: string, errorEvery: number): number {
      const wave = createWave({ seed, spawnInterval: 1, speed: 0.05 });
      const meter = createFocusMeter();
      wave.tick(0);
      let t = 0;
      const dt = 1 / 60;
      while (t < 60) {
        wave.tick(dt);
        t += dt;
        const enemies = wave.state().enemies;
        if (enemies.length === 0) continue;
        const enemy = enemies[0];
        const target = formatFrame(enemy.frame);
        for (let i = 0; i < target.length; i++) {
          if (errorEvery > 0 && i % errorEvery === 0) meter.key(false);
          meter.key(true);
        }
        meter.word();
        while (meter.state().ready) meter.fire();
      }
      return meter.state().bursts;
    }
    const clean = play('sloppy-seed', 0);
    const sloppy = play('sloppy-seed', 5);
    expect(clean).toBeGreaterThan(sloppy);
    expect(sloppy).toBeGreaterThanOrEqual(0);
  });
});