/**
 * Deterministic seeded RNG (pure core — no DOM).
 *
 * Every wave in StackTraceSiege is reproducible from a seed string, so the
 * RNG is the single source of randomness for the whole game. The same seed
 * always produces the same sequence, which makes waves shareable and the
 * generator testable.
 *
 * Implementation: xmur3 string hash → mulberry32 stream.
 */

/** A deterministic random-number generator. */
export interface Rng {
  /** The seed this RNG was created from (normalized to a string). */
  readonly seed: string;
  /** Uniform float in [0, 1). */
  next(): number;
  /** Uniform integer in [0, maxExclusive). */
  int(maxExclusive: number): number;
  /** Uniform integer in [minInclusive, maxExclusive]. */
  range(minInclusive: number, maxInclusive: number): number;
  /** Picks a uniformly random element; throws on an empty array. */
  pick<T>(items: readonly T[]): T;
  /** True with probability `p` (0 ≤ p ≤ 1). */
  chance(p: number): boolean;
  /** Shuffles a copy of the array in place (Fisher–Yates) and returns it. */
  shuffle<T>(items: T[]): T[];
  /** Forks a child RNG deterministically from this one + a label. */
  fork(label: string): Rng;
}

/** xmur3: hashes a string into a 32-bit seed. */
function xmur3(str: string): () => number {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return h >>> 0;
  };
}

/** mulberry32: small, fast, well-distributed 32-bit PRNG. */
function mulberry32(a: number): () => number {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Creates a deterministic RNG from a seed string (or number).
 * The same seed always yields the same sequence.
 */
export function createRng(seed: string | number): Rng {
  const seedStr = String(seed);
  const seedHash = xmur3(seedStr);
  const next = mulberry32(seedHash());

  const rng: Rng = {
    seed: seedStr,
    next,
    int(maxExclusive: number): number {
      if (!Number.isFinite(maxExclusive) || maxExclusive <= 0) {
        throw new RangeError(`int() needs a positive bound, got ${maxExclusive}`);
      }
      return Math.floor(next() * maxExclusive);
    },
    range(minInclusive: number, maxInclusive: number): number {
      return minInclusive + Math.floor(next() * (maxInclusive - minInclusive + 1));
    },
    pick<T>(items: readonly T[]): T {
      if (items.length === 0) throw new RangeError('pick() needs a non-empty array');
      return items[rng.int(items.length)];
    },
    chance(p: number): boolean {
      return next() < p;
    },
    shuffle<T>(items: T[]): T[] {
      for (let i = items.length - 1; i > 0; i--) {
        const j = rng.int(i + 1);
        [items[i], items[j]] = [items[j], items[i]];
      }
      return items;
    },
    fork(label: string): Rng {
      return createRng(`${seedStr}::${label}`);
    },
  };

  return rng;
}