/**
 * Keystroke-efficiency damage math (pure core — no DOM, no canvas).
 *
 * The core scoring idea of StackTraceSiege: damage scales by how few
 * keystrokes you need. Typing a frame perfectly (charsTyped === the
 * frame's target length) is worth exactly BASE_DAMAGE; every extra
 * character dilutes the damage, and every error multiplies it down.
 *
 *   damage = BASE_DAMAGE * (frameLength / charsTyped) * accuracyMultiplier(errors)
 *
 * Properties guaranteed by this module:
 *   - damage is strictly decreasing in charsTyped (extra characters
 *     strictly reduce damage, for charsTyped >= 1);
 *   - damage is strictly decreasing in errors (for errors >= 0);
 *   - perfect typing with zero errors yields exactly BASE_DAMAGE;
 *   - the function is pure and deterministic.
 */

import { formatFrame, type Frame } from './trace';

/** Damage dealt for a perfect, error-free typing of a frame. */
export const BASE_DAMAGE = 10;

/** Fractional damage lost per error (accuracy multiplier = 1 / (1 + k*errors)). */
export const ERROR_PENALTY = 0.15;

/**
 * The player's active zone: the range of keystroke counts where damage
 * is at least half of base. Typing within [1, frameLength] keeps the
 * efficiency ratio >= 1, so damage never drops below BASE_DAMAGE there
 * (with zero errors).
 */
export function activeZone(frame: Frame): { min: number; max: number } {
  return { min: 1, max: frameLength(frame) };
}

/**
 * The number of characters the player must type to clear a frame:
 * the length of its canonical `at fn (file:line:col)` rendering.
 */
export function frameLength(frame: Frame): number {
  return formatFrame(frame).length;
}

/**
 * Accuracy multiplier: 1.0 with no errors, decaying as errors accumulate.
 * Strictly decreasing for errors >= 0.
 */
export function accuracyMultiplier(errors: number): number {
  const e = Math.max(0, errors);
  return 1 / (1 + ERROR_PENALTY * e);
}

/**
 * Computes the damage a frame deals given how many characters the player
 * typed and how many errors they made.
 *
 * @param frame      The target frame being typed.
 * @param charsTyped Total keystrokes spent (clamped to >= 1).
 * @param errors     Keystroke errors made (clamped to >= 0).
 * @returns Damage as a float. Perfect typing (charsTyped === frameLength,
 *          errors === 0) yields exactly BASE_DAMAGE.
 */
export function computeDamage(frame: Frame, charsTyped: number, errors: number): number {
  const target = frameLength(frame);
  const typed = Math.max(1, Math.floor(charsTyped));
  const efficiency = target / typed;
  return BASE_DAMAGE * efficiency * accuracyMultiplier(errors);
}

/**
 * Convenience wrapper used by the HUD: damage preview for a frame given
 * the keystrokes and errors so far. Identical to computeDamage, kept
 * separate so UI code can express intent.
 */
export function damagePreview(frame: Frame, charsTyped: number, errors: number): number {
  return computeDamage(frame, charsTyped, errors);
}