/**
 * Stack-trace types and parser (pure core — no DOM, no canvas).
 *
 * Turns raw V8-style stack strings into structured frames:
 *
 *   TypeError: x is not a function
 *       at foo (/app/src/foo.js:12:5)
 *       at bar (/app/src/bar.js:34:10)
 *
 * becomes
 *
 *   { errorClass: 'TypeError', message: 'x is not a function',
 *     frames: [ { fn: 'foo', file: '/app/src/foo.js', line: 12, col: 5 }, ... ] }
 *
 * Handles Node traces, browser traces (file:// URLs), async frames,
 * anonymous frames, and React render traces (which interleave
 * `in ComponentName` lines that carry no position).
 */

/** A single parsed stack-trace frame. */
export interface Frame {
  /** Function/method name, e.g. `foo`, `Object.<anonymous>`, `new Promise`. */
  fn: string;
  /** Source file path (file:// scheme stripped). `<anonymous>` when unknown. */
  file: string;
  /** 1-based line number; 0 when the frame has no position. */
  line: number;
  /** 1-based column number; 0 when the frame has no position. */
  col: number;
}

/** A parsed stack trace: the error header plus its frames. */
export interface Trace {
  /** Error class, e.g. `TypeError`, `RangeError`, `Error`. */
  errorClass: string;
  /** The message after `ErrorClass:` (may be empty). */
  message: string;
  /** Parsed frames, top of stack first. */
  frames: Frame[];
}

/** Name used for frames with no function name. */
export const ANON_FN = '<anonymous>';

/** Header line: `TypeError: msg`, `RangeError`, or a bare message. */
const HEADER_RE = /^([A-Za-z_$][\w$]*(?:Error)?)(?::\s*(.*))?$/;

/** `at [async ]fn (location)` — named frame with a location in parens. */
const AT_NAMED_RE = /^\s*at\s+(?:async\s+)?(.+?)\s+\((.+)\)\s*$/;

/** `at location` — anonymous frame, location only. */
const AT_ANON_RE = /^\s*at\s+(.+?)\s*$/;

/** `file:line:col` at the end of a location string. */
const POSITION_RE = /^(.*):(\d+):(\d+)$/;

/**
 * Normalizes a location string into a Frame.
 * Strips the `file://` scheme and resolves `file:///x` to `/x`.
 * Locations without a `:line:col` suffix (e.g. `<anonymous>`) get line/col 0.
 */
export function parseLocation(location: string): { file: string; line: number; col: number } {
  let file = location.trim();
  file = file.replace(/^file:\/\//, '');
  const m = POSITION_RE.exec(file);
  if (m) {
    return { file: m[1], line: Number(m[2]), col: Number(m[3]) };
  }
  return { file, line: 0, col: 0 };
}

/**
 * Parses a single `at ...` frame line into a Frame.
 * Returns null when the line is not a frame line (e.g. React's
 * `in ComponentName` lines or blank lines).
 */
export function parseFrame(line: string): Frame | null {
  const named = AT_NAMED_RE.exec(line);
  if (named) {
    const loc = parseLocation(named[2]);
    return { fn: named[1], ...loc };
  }
  const anon = AT_ANON_RE.exec(line);
  if (anon) {
    const raw = anon[1];
    // `at /path/file.js:1:2` or `at <anonymous>` — anonymous frame;
    // `at Suspense` (React component with no position) — named frame.
    const looksLikeLocation = raw.includes('/') || raw.includes(':') || raw.startsWith('<');
    if (looksLikeLocation) {
      const loc = parseLocation(raw);
      return { fn: ANON_FN, ...loc };
    }
    return { fn: raw, file: '<anonymous>', line: 0, col: 0 };
  }
  return null;
}

/**
 * Parses a raw stack-trace string into a Trace.
 *
 * The first non-empty line is treated as the error header
 * (`ErrorClass: message`); every subsequent `at ...` line becomes a frame.
 * Lines that are not `at ...` (React `in Component` lines, separators)
 * are skipped. Never throws — malformed input yields an empty trace.
 */
export function parseTrace(raw: string): Trace {
  const lines = raw.split('\n');
  let errorClass = 'Error';
  let message = '';
  const frames: Frame[] = [];

  let headerSeen = false;
  for (const line of lines) {
    if (line.trim() === '') continue;

    if (!headerSeen) {
      headerSeen = true;
      const header = HEADER_RE.exec(line.trim());
      if (header) {
        errorClass = header[1];
        message = header[2] ?? '';
        continue;
      }
      // Not a recognizable header (e.g. a trace that starts with `at ...`);
      // fall through and treat it as a frame.
    }

    const frame = parseFrame(line);
    if (frame) frames.push(frame);
  }

  return { errorClass, message, frames };
}

/**
 * Formats a frame back into a canonical `at fn (file:line:col)` line.
 * Frames without a position render as `at fn (file)`.
 */
export function formatFrame(frame: Frame): string {
  const location = frame.line > 0 ? `${frame.file}:${frame.line}:${frame.col}` : frame.file;
  return `at ${frame.fn} (${location})`;
}

/**
 * Formats a whole Trace back into a raw stack string
 * (header line followed by one `at ...` line per frame).
 */
export function formatTrace(trace: Trace): string {
  const header = trace.message ? `${trace.errorClass}: ${trace.message}` : trace.errorClass;
  return [header, ...trace.frames.map(formatFrame)].join('\n');
}