/**
 * Trace corpus loader (pure core — no DOM).
 *
 * The bundled corpus is a set of genuine-looking stack traces (Node errors,
 * browser errors, async rejections, React render traces). The loader parses
 * each raw string with `parseTrace`, validates it, and tags it with its
 * error class so the wave spawner and the seeded generator can sample by
 * class.
 *
 * A plugin may supply its own corpus (e.g. live Sentry issues) by passing
 * raw strings to `loadCorpus` — the default corpus is just the bundled one.
 */

import { parseTrace, type Trace } from './trace';

/** Where a corpus entry came from. */
export type TraceSource = 'node' | 'browser' | 'async' | 'react' | 'custom';

/** A raw corpus entry: a stack string plus provenance. */
export interface RawTraceEntry {
  source: TraceSource;
  raw: string;
}

/** A loaded corpus entry: parsed trace tagged by error class and source. */
export interface CorpusEntry {
  /** Parsed trace (header + frames). */
  trace: Trace;
  /** Error class of the trace, e.g. `TypeError`. */
  errorClass: string;
  /** Provenance of the trace. */
  source: TraceSource;
}

/** A loaded corpus: entries plus fast lookup by error class. */
export interface Corpus {
  entries: readonly CorpusEntry[];
  /** Distinct error classes present in the corpus, sorted. */
  errorClasses: readonly string[];
  /** All entries with the given error class (may be empty). */
  byErrorClass(errorClass: string): CorpusEntry[];
}

/**
 * The bundled corpus: genuine Node/browser/async/React stack traces.
 * These are the "real trace fragments" the game shoots at.
 */
export const BUNDLED_CORPUS: readonly RawTraceEntry[] = [
  {
    source: 'node',
    raw: [
      'TypeError: Cannot read properties of undefined (reading "map")',
      '    at buildRows (/app/src/rows.js:42:18)',
      '    at renderTable (/app/src/table.js:17:9)',
      '    at Module._compile (node:internal/modules/cjs/loader:1105:14)',
      '    at Object.Module._extensions..js (node:internal/modules/cjs/loader:1159:10)',
    ].join('\n'),
  },
  {
    source: 'node',
    raw: [
      'TypeError: user.normalize is not a function',
      '    at normalizeUser (/app/src/users.js:88:23)',
      '    at handleSignup (/app/src/routes.js:31:5)',
      '    at Layer.handle [as handle_request] (/app/node_modules/express/lib/router/layer.js:95:5)',
    ].join('\n'),
  },
  {
    source: 'node',
    raw: [
      'RangeError: Maximum call stack size exceeded',
      '    at recurse (/app/src/tree.js:12:3)',
      '    at recurse (/app/src/tree.js:14:10)',
      '    at recurse (/app/src/tree.js:14:10)',
      '    at walk (/app/src/tree.js:20:1)',
    ].join('\n'),
  },
  {
    source: 'node',
    raw: [
      'ReferenceError: config is not defined',
      '    at loadSettings (/app/src/config.js:7:11)',
      '    at bootstrap (/app/src/main.js:3:1)',
    ].join('\n'),
  },
  {
    source: 'browser',
    raw: [
      'TypeError: Cannot set properties of null (setting "innerHTML")',
      '    at mountPanel (file:///app/dist/panel.js:55:22)',
      '    at render (file:///app/dist/app.js:12:3)',
      '    at fire (file:///app/dist/events.js:88:7)',
    ].join('\n'),
  },
  {
    source: 'browser',
    raw: [
      'RangeError: Invalid array length',
      '    at expand (file:///app/dist/buffer.js:23:15)',
      '    at Array.<anonymous> (file:///app/dist/buffer.js:41:9)',
      '    at flush (file:///app/dist/buffer.js:60:2)',
    ].join('\n'),
  },
  {
    source: 'async',
    raw: [
      'TypeError: Cannot destructure property "id" of "row" as it is undefined.',
      '    at async loadRow (/app/src/store.js:19:11)',
      '    at async Promise.all (index 2)',
      '    at async fetchAll (/app/src/store.js:44:5)',
    ].join('\n'),
  },
  {
    source: 'async',
    raw: [
      'ReferenceError: await is not defined',
      '    at async saveDraft (/app/src/editor.js:71:1)',
      '    at async Promise.then (index 0)',
      '    at async onInput (/app/src/editor.js:12:3)',
    ].join('\n'),
  },
  {
    source: 'react',
    raw: [
      'TypeError: Cannot read properties of undefined (reading "filter")',
      '    at TodoList (/app/src/TodoList.js:24:17)',
      '    at renderWithHooks (node_modules/react-dom/cjs/react-dom.development.js:14985:18)',
      '    at updateFunctionComponent (node_modules/react-dom/cjs/react-dom.development.js:19591:20)',
      '    at beginWork (node_modules/react-dom/cjs/react-dom.development.js:21623:16)',
    ].join('\n'),
  },
  {
    source: 'react',
    raw: [
      'Error: Minified React error #31; visit https://reactjs.org/docs/error-decoder.html?invariant=31',
      '    at Object.<anonymous> (file:///app/dist/main.js:1:1)',
      '    at Suspense',
      '    at ErrorBoundary (file:///app/src/ErrorBoundary.js:9:2)',
    ].join('\n'),
  },
];

/**
 * Loads a corpus from raw trace entries: parses each string, validates it
 * has at least one frame, and tags it by error class. Entries that fail to
 * parse into any frame are dropped (a corpus should never carry garbage).
 */
export function loadCorpus(entries: readonly RawTraceEntry[] = BUNDLED_CORPUS): Corpus {
  const loaded: CorpusEntry[] = [];
  for (const entry of entries) {
    const trace = parseTrace(entry.raw);
    if (trace.frames.length === 0) continue;
    loaded.push({ trace, errorClass: trace.errorClass, source: entry.source });
  }

  const errorClasses = [...new Set(loaded.map((e) => e.errorClass))].sort();

  return {
    entries: loaded,
    errorClasses,
    byErrorClass(errorClass: string): CorpusEntry[] {
      return loaded.filter((e) => e.errorClass === errorClass);
    },
  };
}

/** The default bundled corpus, pre-loaded. */
export const DEFAULT_CORPUS: Corpus = loadCorpus();