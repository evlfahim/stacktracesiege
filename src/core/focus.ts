/**
 * Focus / Overclock meter (pure core — no DOM, no canvas).
 *
 * The Focus meter turns *sustained* correct typing into a burst:
 *
 *   - every correct keystroke adds `CHARGE_PER_CORRECT_KEY` to the meter;
 *   - every error subtracts `CHARGE_PER_ERROR` (errors hurt focus);
 *   - the meter decays by `DECAY_PER_SECOND * dt` while idle;
 *   - when the meter reaches `CHARGE_THRESHOLD` the Overclock burst fires
 *     once, the meter resets to 0, and the burst is recorded in history.
 *
 * The design rule (from the plan): the burst **cannot fire from a single
 * isolated word**. A word shorter than `MIN_WORD_LENGTH` characters only
 * charges the meter while it is *partially* typed — the moment the word
 * completes, its charge is banked into `wordCharge` and stops counting
 * toward the threshold. So a lone short word can never push the meter to
 * the threshold on its own; the player must sustain correct typing across
 * multiple words to fire Overclock.
 *
 * The meter is pure state: feed it keystrokes and time, read `state()`.
 * No RNG is involved, so it is trivially deterministic and testable.
 */

/** Charge added per correct keystroke. */
export const CHARGE_PER_CORRECT_KEY = 1;

/** Charge lost per error keystroke. */
export const CHARGE_PER_ERROR = 2;

/** Meter units lost per idle second (decay). */
export const DECAY_PER_SECOND = 0.5;

/** Meter units required to fire the Overclock burst. */
export const CHARGE_THRESHOLD = 40;

/**
 * Words shorter than this never contribute their *completed* charge to the
 * threshold — only partial typing of a word counts. This is what makes the
 * burst impossible from one isolated short word.
 */
export const MIN_WORD_LENGTH = 6;

/** Burst multiplier applied to damage while overclocked (step 8 uses it). */
export const OVERCLOCK_MULTIPLIER = 2;

/** How long an overclock burst lasts, in seconds. */
export const OVERCLOCK_DURATION = 5;

/** A single Overclock burst record. */
export interface OverclockEvent {
  /** 1-based index of this burst within the run. */
  index: number;
  /** Meter value at the moment the burst fired (>= threshold). */
  charge: number;
  /** Total correct keystrokes banked so far (including this burst). */
  correctKeystrokes: number;
  /** Total errors so far. */
  errors: number;
  /** Word count at the moment the burst fired. */
  words: number;
}

/** Snapshot of the focus meter. */
export interface FocusState {
  /** Current meter charge, clamped to [0, threshold]. */
  charge: number;
  /** Charge required to fire the next burst. */
  threshold: number;
  /** True when the meter is at/over threshold and a burst is ready. */
  ready: boolean;
  /** True while an overclock burst is active (within its duration). */
  overclocked: boolean;
  /** Seconds remaining on the active overclock burst. */
  overclockRemaining: number;
  /** Total correct keystrokes fed so far. */
  correctKeystrokes: number;
  /** Total error keystrokes fed so far. */
  errors: number;
  /** Words completed so far. */
  words: number;
  /**
   * Charge banked by completed short words (never counts to threshold).
   * This is the word's *earned* charge (unclamped): a short word typed
   * while the meter is already at threshold still banks what it earned,
   * even though nothing landed on the meter.
   */
  wordCharge: number;
  /** Number of bursts fired so far. */
  bursts: number;
  /** History of fired bursts, oldest first. */
  history: OverclockEvent[];
}

/** Options for the focus meter. */
export interface FocusOptions {
  /** Charge per correct keystroke (default `CHARGE_PER_CORRECT_KEY`). */
  chargePerCorrectKey?: number;
  /** Charge lost per error (default `CHARGE_PER_ERROR`). */
  chargePerError?: number;
  /** Decay per idle second (default `DECAY_PER_SECOND`). */
  decayPerSecond?: number;
  /** Threshold to fire a burst (default `CHARGE_THRESHOLD`). */
  threshold?: number;
  /** Minimum word length whose completion stops charging (default `MIN_WORD_LENGTH`). */
  minWordLength?: number;
  /** Overclock burst duration in seconds (default `OVERCLOCK_DURATION`). */
  overclockDuration?: number;
}

/** The focus meter handle returned by `createFocusMeter`. */
export interface FocusMeter {
  /** Feeds one keystroke. `correct` = matched the expected character. */
  key(correct: boolean): void;
  /** Marks the current word complete; banks its charge if it was short. */
  word(): void;
  /** Advances time by `dt` seconds: applies decay and overclock expiry. */
  tick(dt: number): void;
  /**
   * Fires the Overclock burst if the meter is ready. Returns the burst
   * event, or null when the meter is not ready.
   */
  fire(): OverclockEvent | null;
  /** Current state snapshot. */
  state(): FocusState;
  /** Resets the meter (and burst history) to zero. */
  reset(): void;
}

/**
 * Creates a Focus/Overclock meter.
 *
 * Invariants:
 *   - charge is always within [0, threshold];
 *   - a burst fires only when charge >= threshold, and firing resets
 *     charge to 0;
 *   - completing a word of length < minWordLength banks its charge into
 *     `wordCharge` and removes it from `charge`, so one isolated short
 *     word can never fire a burst.
 */
export function createFocusMeter(options: FocusOptions = {}): FocusMeter {
  const perKey = Math.max(0, options.chargePerCorrectKey ?? CHARGE_PER_CORRECT_KEY);
  const perError = Math.max(0, options.chargePerError ?? CHARGE_PER_ERROR);
  const decay = Math.max(0, options.decayPerSecond ?? DECAY_PER_SECOND);
  const threshold = Math.max(1, options.threshold ?? CHARGE_THRESHOLD);
  const minWordLength = Math.max(1, Math.floor(options.minWordLength ?? MIN_WORD_LENGTH));
  const duration = Math.max(0, options.overclockDuration ?? OVERCLOCK_DURATION);

  let charge = 0;
  let correctKeystrokes = 0;
  let errors = 0;
  let words = 0;
  let wordCharge = 0;
  let wordLength = 0;
  let wordLiveCharge = 0; // charge the *current* word actually added to `charge` (clamped-aware)
  let wordEarnedCharge = 0; // charge the *current* word earned, ignoring the clamp
  let bursts = 0;
  let history: OverclockEvent[] = [];
  let overclockRemaining = 0;

  function key(correct: boolean): void {
    if (correct) {
      correctKeystrokes++;
      wordLength++;
      const before = charge;
      charge = Math.min(threshold, charge + perKey);
      // Clamped-aware: only the charge that actually landed on the meter
      // belongs to this word. When the meter is already at threshold, extra
      // correct keys add nothing live — so banking a short word at the
      // threshold subtracts 0 and leaves the meter untouched.
      wordLiveCharge += charge - before;
      // The word's earned charge is tracked separately so `wordCharge`
      // reflects what the word was worth, even when the clamp hid it.
      wordEarnedCharge += perKey;
    } else {
      errors++;
      charge = Math.max(0, charge - perError);
    }
  }

  function word(): void {
    words++;
    if (wordLength > 0 && wordLength < minWordLength) {
      // Bank the short word's charge: it counts toward nothing. Subtract
      // exactly what this word contributed to the meter (clamped-aware),
      // so the live charge returns to what it was before the word started,
      // while `wordCharge` records the word's full earned value.
      wordCharge += wordEarnedCharge;
      charge = Math.max(0, charge - wordLiveCharge);
    }
    // A long word's charge stays live and counts toward the threshold.
    wordLength = 0;
    wordLiveCharge = 0;
    wordEarnedCharge = 0;
  }

  function tick(dt: number): void {
    if (!(dt >= 0)) return;
    if (decay > 0) charge = Math.max(0, charge - decay * dt);
    if (overclockRemaining > 0) overclockRemaining = Math.max(0, overclockRemaining - dt);
  }

  function fire(): OverclockEvent | null {
    if (charge < threshold) return null;
    bursts++;
    const event: OverclockEvent = {
      index: bursts,
      charge,
      correctKeystrokes,
      errors,
      words,
    };
    history.push(event);
    charge = 0;
    overclockRemaining = duration;
    return event;
  }

  function state(): FocusState {
    return {
      charge,
      threshold,
      ready: charge >= threshold,
      overclocked: overclockRemaining > 0,
      overclockRemaining,
      correctKeystrokes,
      errors,
      words,
      wordCharge,
      bursts,
      history,
    };
  }

  function reset(): void {
    charge = 0;
    correctKeystrokes = 0;
    errors = 0;
    words = 0;
    wordCharge = 0;
    wordLength = 0;
    wordLiveCharge = 0;
    wordEarnedCharge = 0;
    bursts = 0;
    history = [];
    overclockRemaining = 0;
  }

  return { key, word, tick, fire, state, reset };
}