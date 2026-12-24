/**
 * Core entry point placeholder.
 *
 * The pure game logic (reducer, seeded RNG, trace parser, corpus, damage
 * math, difficulty curve) lives here in `src/core/` — no DOM, no canvas.
 * Filled in by steps 2–13 of SENTRY-PLAN.md.
 */

export const GAME_NAME = 'StackTraceSiege';

export * from './trace';
export * from './rng';
export * from './corpus';
export * from './generator';
export * from './damage';
export * from './fix';
export * from './wave';
export * from './focus';
export * from './reducer';

/** Returns the game title; keeps the module non-empty and testable. */
export function gameName(): string {
  return GAME_NAME;
}