/**
 * Seeded trace generator (pure core — no DOM).
 *
 * Emits endless waves of frames by sampling the corpus and synthesizing
 * new frames from its vocabulary. Every emission is tagged by error class
 * and is fully reproducible from a seed string: the same seed always
 * produces the same frames.
 */

import type { Corpus, CorpusEntry } from './corpus';
import { DEFAULT_CORPUS } from './corpus';
import { createRng, type Rng } from './rng';
import { ANON_FN, formatFrame, type Frame, type Trace } from './trace';

/** A generated trace candidate: parsed trace plus its error-class tag. */
export interface GeneratedTrace {
  /** Parsed trace (header + frames). */
  trace: Trace;
  /** Error class tag, e.g. `TypeError`. */
  errorClass: string;
  /** Provenance: sampled from the corpus, or synthesized. */
  origin: 'corpus' | 'synthesized';
}

/** Options for the seeded generator. */
export interface GeneratorOptions {
  /** Corpus to sample from. Defaults to the bundled corpus. */
  corpus?: Corpus;
  /** Seed string (or number) for reproducibility. */
  seed?: string | number;
  /**
   * Difficulty level (1-based). Higher levels produce deeper traces and
   * longer frames. Clamped to ≥ 1.
   */
  level?: number;
  /**
   * Probability that a generated trace is sampled verbatim from the corpus
   * instead of synthesized. Defaults to 0.5; clamped to [0, 1].
   */
  corpusRatio?: number;
}

/** Message templates per error class, used when synthesizing. */
const MESSAGES: Record<string, string[]> = {
  TypeError: [
    'Cannot read properties of undefined (reading "map")',
    'x is not a function',
    'Cannot set properties of null (setting "innerHTML")',
    'Cannot destructure property "id" of "row" as it is undefined.',
  ],
  RangeError: [
    'Maximum call stack size exceeded',
    'Invalid array length',
    'Invalid string length',
  ],
  ReferenceError: [
    'config is not defined',
    'await is not defined',
    'legacyHandler is not defined',
  ],
  SyntaxError: [
    'Unexpected token \')\'',
    'Unexpected end of input',
  ],
  Error: [
    'Minified React error #31',
    'boom',
    'something broke during render',
  ],
};

/** Function-name vocabulary for synthesized frames. */
const FN_NAMES = [
  'render', 'mount', 'update', 'handleClick', 'fetchData', 'normalize',
  'buildRows', 'parseFrame', 'loadCorpus', 'spawnEnemy', 'tick', 'reduce',
  'computeDamage', 'applyFix', 'formatFrame', 'parseLocation', 'bootstrap',
  'handleSignup', 'loadSettings', 'expand', 'flush', 'recurse', 'walk',
];

/** File-path vocabulary for synthesized frames. */
const FILES = [
  '/app/src/app.js', '/app/src/store.js', '/app/src/rows.js',
  '/app/src/tree.js', '/app/src/editor.js', '/app/src/users.js',
  '/app/dist/main.js', '/app/dist/panel.js',
  'node_modules/react-dom/cjs/react-dom.development.js',
];

/** Extra path segments appended at higher levels to lengthen frames. */
const DEEP_SEGMENTS = [
  'components', 'hooks', 'services', 'utils', 'internal', 'adapters',
  'middleware', 'selectors', 'reducers', 'helpers',
];

/**
 * Creates a seeded generator over a corpus.
 *
 * The generator is deterministic: `createGenerator({ seed: 'abc' })` and
 * another with the same seed emit identical traces forever.
 */
export function createGenerator(options: GeneratorOptions = {}) {
  const corpus = options.corpus ?? DEFAULT_CORPUS;
  const rng: Rng = createRng(options.seed ?? 'siege');
  const corpusRatio = Math.min(1, Math.max(0, options.corpusRatio ?? 0.5));

  /** Mutable current level (≥ 1); raised by the wave spawner as waves progress. */
  let currentLevel = Math.max(1, Math.floor(options.level ?? 1));

  /** Effective difficulty level (≥ 1). */
  function level(): number {
    return currentLevel;
  }

  /** Sets the difficulty level without resetting the RNG stream. */
  function setLevel(next: number): void {
    currentLevel = Math.max(1, Math.floor(next));
  }

  /** How many frames a synthesized trace should have at this level. */
  function frameCount(): number {
    const base = 2;
    const extra = Math.min(6, level() - 1);
    return base + extra + rng.int(2); // +0..1 jitter
  }

  /** Synthesizes one frame from the corpus vocabulary. */
  function synthFrame(): Frame {
    const fn = rng.pick(FN_NAMES);
    let file = rng.pick(FILES);
    // Higher levels lengthen frames: append extra path segments.
    const extra = Math.min(4, level() - 1);
    for (let i = 0; i < extra; i++) {
      file = file.replace(/\.js$/, `/${rng.pick(DEEP_SEGMENTS)}/${rng.pick(FN_NAMES)}.js`);
    }
    const line = rng.range(1, 40 + level() * 10);
    const col = rng.range(1, 30);
    // Occasionally emit an anonymous frame (no position), like real traces.
    if (rng.chance(0.08)) {
      return { fn: ANON_FN, file, line: 0, col: 0 };
    }
    return { fn, file, line, col };
  }

  /** Picks an error class, preferring classes present in the corpus. */
  function pickErrorClass(): string {
    const classes = corpus.errorClasses.length > 0 ? corpus.errorClasses : Object.keys(MESSAGES);
    return rng.pick(classes);
  }

  /** Synthesizes a whole trace tagged by error class. */
  function synthTrace(): GeneratedTrace {
    const errorClass = pickErrorClass();
    const messages = MESSAGES[errorClass] ?? MESSAGES.Error;
    const message = rng.pick(messages);
    const count = frameCount();
    const frames: Frame[] = [];
    for (let i = 0; i < count; i++) frames.push(synthFrame());
    return { trace: { errorClass, message, frames }, errorClass, origin: 'synthesized' };
  }

  /** Samples a corpus entry verbatim and tags it. */
  function sampleCorpus(): GeneratedTrace {
    const entry: CorpusEntry = rng.pick(corpus.entries);
    return { trace: entry.trace, errorClass: entry.errorClass, origin: 'corpus' };
  }

  /**
   * Generates one trace candidate tagged by error class.
   * With probability `corpusRatio` it is sampled verbatim from the corpus;
   * otherwise it is synthesized at the current difficulty level.
   */
  function generate(): GeneratedTrace {
    if (corpus.entries.length > 0 && rng.chance(corpusRatio)) {
      return sampleCorpus();
    }
    return synthTrace();
  }

  /** Generates `count` trace candidates (deterministic order). */
  function generateWave(count: number): GeneratedTrace[] {
    const out: GeneratedTrace[] = [];
    for (let i = 0; i < count; i++) out.push(generate());
    return out;
  }

  /** Formats a generated trace back into a raw stack string. */
  function toRaw(generated: GeneratedTrace): string {
    const header = generated.trace.message
      ? `${generated.trace.errorClass}: ${generated.trace.message}`
      : generated.trace.errorClass;
    return [header, ...generated.trace.frames.map(formatFrame)].join('\n');
  }

  return {
    generate,
    setLevel,
    generateWave,
    toRaw,
    /** Exposed for tests/debugging: the underlying RNG. */
    rng,
  };
}

/** Generator handle type (inferred from `createGenerator`). */
export type Generator = ReturnType<typeof createGenerator>;