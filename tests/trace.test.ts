import { describe, it, expect } from 'vitest';
import {
  parseTrace,
  parseFrame,
  parseLocation,
  formatFrame,
  formatTrace,
  ANON_FN,
  type Trace,
} from '../src/core/trace';

// ---------------------------------------------------------------------------
// Fixture traces: genuine Node/browser error shapes.
// ---------------------------------------------------------------------------

const NODE_TYPE_ERROR = `TypeError: x is not a function
    at foo (/app/src/foo.js:12:5)
    at bar (/app/src/bar.js:34:10)
    at Object.<anonymous> (/app/src/index.js:3:1)
    at Module._compile (node:internal/modules/cjs/loader:1105:14)`;

const BROWSER_RANGE_ERROR = `RangeError: Maximum call stack size exceeded
    at recurse (file:///app/src/recurse.js:7:3)
    at recurse (file:///app/src/recurse.js:7:3)
    at <anonymous>`;

const ASYNC_REJECTION = `UnhandledPromiseRejection: boom
    at async Promise.all (index 0)
    at async loadUser (/app/src/users.js:21:17)
    at async main (/app/src/main.js:5:1)`;

const REACT_RENDER_TRACE = `Error: Nothing was thrown from render
    at Suspense
    at ErrorBoundary (src/ErrorBoundary.js:9:11)
    in Div
    at App (src/App.js:4:25)`;

const BARE_ERROR = `Error: bad input`;

// ---------------------------------------------------------------------------
// parseTrace
// ---------------------------------------------------------------------------

describe('parseTrace', () => {
  it('parses a Node TypeError into class, message and frames', () => {
    const trace = parseTrace(NODE_TYPE_ERROR);
    expect(trace.errorClass).toBe('TypeError');
    expect(trace.message).toBe('x is not a function');
    expect(trace.frames).toHaveLength(4);
    expect(trace.frames[0]).toEqual({
      fn: 'foo',
      file: '/app/src/foo.js',
      line: 12,
      col: 5,
    });
    expect(trace.frames[1]).toEqual({
      fn: 'bar',
      file: '/app/src/bar.js',
      line: 34,
      col: 10,
    });
    expect(trace.frames[2].fn).toBe('Object.<anonymous>');
    expect(trace.frames[3].file).toBe('node:internal/modules/cjs/loader');
    expect(trace.frames[3].line).toBe(1105);
    expect(trace.frames[3].col).toBe(14);
  });

  it('strips the file:// scheme from browser traces', () => {
    const trace = parseTrace(BROWSER_RANGE_ERROR);
    expect(trace.errorClass).toBe('RangeError');
    expect(trace.frames[0].file).toBe('/app/src/recurse.js');
    expect(trace.frames[0].line).toBe(7);
    expect(trace.frames[0].col).toBe(3);
  });

  it('marks position-less frames with line/col 0', () => {
    const trace = parseTrace(BROWSER_RANGE_ERROR);
    const last = trace.frames[trace.frames.length - 1];
    expect(last.fn).toBe(ANON_FN);
    expect(last.line).toBe(0);
    expect(last.col).toBe(0);
  });

  it('parses async frames and drops the "async" keyword', () => {
    const trace = parseTrace(ASYNC_REJECTION);
    expect(trace.errorClass).toBe('UnhandledPromiseRejection');
    expect(trace.frames[0].fn).toBe('Promise.all');
    expect(trace.frames[1]).toEqual({
      fn: 'loadUser',
      file: '/app/src/users.js',
      line: 21,
      col: 17,
    });
  });

  it('skips React "in Component" lines but keeps real frames', () => {
    const trace = parseTrace(REACT_RENDER_TRACE);
    expect(trace.errorClass).toBe('Error');
    expect(trace.frames.map((f) => f.fn)).toEqual(['Suspense', 'ErrorBoundary', 'App']);
    expect(trace.frames[1]).toEqual({
      fn: 'ErrorBoundary',
      file: 'src/ErrorBoundary.js',
      line: 9,
      col: 11,
    });
  });

  it('handles a header-only trace with no frames', () => {
    const trace = parseTrace(BARE_ERROR);
    expect(trace.errorClass).toBe('Error');
    expect(trace.message).toBe('bad input');
    expect(trace.frames).toEqual([]);
  });

  it('handles an error class with no message', () => {
    const trace = parseTrace('RangeError');
    expect(trace.errorClass).toBe('RangeError');
    expect(trace.message).toBe('');
    expect(trace.frames).toEqual([]);
  });

  it('never throws on garbage input', () => {
    for (const raw of ['', '   \n\n  ', '%%% ???', 'at foo (a.js:1:2)']) {
      const trace = parseTrace(raw);
      expect(trace).toBeDefined();
      expect(Array.isArray(trace.frames)).toBe(true);
    }
    // A trace that starts directly with a frame line still parses that frame.
    const trace = parseTrace('at foo (a.js:1:2)');
    expect(trace.frames).toHaveLength(1);
    expect(trace.frames[0].fn).toBe('foo');
  });

  it('round-trips a trace through formatTrace/parseTrace', () => {
    const original = parseTrace(NODE_TYPE_ERROR);
    const reparsed = parseTrace(formatTrace(original));
    expect(reparsed).toEqual(original);
  });
});

// ---------------------------------------------------------------------------
// parseFrame / parseLocation
// ---------------------------------------------------------------------------

describe('parseFrame', () => {
  it('parses a named frame with position', () => {
    expect(parseFrame('    at foo (/app/src/foo.js:12:5)')).toEqual({
      fn: 'foo',
      file: '/app/src/foo.js',
      line: 12,
      col: 5,
    });
  });

  it('parses an anonymous frame (location only)', () => {
    expect(parseFrame('    at /app/src/foo.js:12:5')).toEqual({
      fn: ANON_FN,
      file: '/app/src/foo.js',
      line: 12,
      col: 5,
    });
  });

  it('returns null for non-frame lines', () => {
    expect(parseFrame('TypeError: nope')).toBeNull();
    expect(parseFrame('    in Div')).toBeNull();
    expect(parseFrame('')).toBeNull();
  });
});

describe('parseLocation', () => {
  it('splits file:line:col', () => {
    expect(parseLocation('/app/a.js:1:2')).toEqual({ file: '/app/a.js', line: 1, col: 2 });
  });

  it('strips file:// and collapses file:/// to /', () => {
    expect(parseLocation('file:///app/a.js:3:4')).toEqual({
      file: '/app/a.js',
      line: 3,
      col: 4,
    });
  });

  it('handles positions without line/col', () => {
    expect(parseLocation('<anonymous>')).toEqual({
      file: '<anonymous>',
      line: 0,
      col: 0,
    });
  });
});

// ---------------------------------------------------------------------------
// formatFrame
// ---------------------------------------------------------------------------

describe('formatFrame', () => {
  it('formats a positioned frame canonically', () => {
    const frame = { fn: 'foo', file: '/app/a.js', line: 12, col: 5 };
    expect(formatFrame(frame)).toBe('at foo (/app/a.js:12:5)');
  });

  it('omits position when line is 0', () => {
    const frame = { fn: ANON_FN, file: '<anonymous>', line: 0, col: 0 };
    expect(formatFrame(frame)).toBe(`at ${ANON_FN} (<anonymous>)`);
  });
});

// ---------------------------------------------------------------------------
// Type-shape sanity: every fixture parses into well-formed Trace objects.
// ---------------------------------------------------------------------------

describe('trace type shape', () => {
  const fixtures: Trace[] = [
    parseTrace(NODE_TYPE_ERROR),
    parseTrace(BROWSER_RANGE_ERROR),
    parseTrace(ASYNC_REJECTION),
    parseTrace(REACT_RENDER_TRACE),
  ];

  it.each(fixtures.map((t, i) => [i, t]))('fixture %i is well-formed', (_i, trace) => {
    expect(typeof trace.errorClass).toBe('string');
    expect(typeof trace.message).toBe('string');
    for (const f of trace.frames) {
      expect(typeof f.fn).toBe('string');
      expect(f.fn.length).toBeGreaterThan(0);
      expect(typeof f.file).toBe('string');
      expect(Number.isInteger(f.line)).toBe(true);
      expect(Number.isInteger(f.col)).toBe(true);
      expect(f.line).toBeGreaterThanOrEqual(0);
      expect(f.col).toBeGreaterThanOrEqual(0);
    }
  });
});