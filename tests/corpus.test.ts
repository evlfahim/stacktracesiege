import { describe, expect, it } from 'vitest';
import {
  BUNDLED_CORPUS,
  DEFAULT_CORPUS,
  loadCorpus,
  type RawTraceEntry,
} from '../src/core/corpus';
import { createGenerator } from '../src/core/generator';
import { createRng } from '../src/core/rng';
import { formatTrace, parseTrace } from '../src/core/trace';

describe('corpus loader', () => {
  it('loads the bundled corpus and parses every entry', () => {
    expect(DEFAULT_CORPUS.entries.length).toBe(BUNDLED_CORPUS.length);
    for (const entry of DEFAULT_CORPUS.entries) {
      expect(entry.trace.frames.length).toBeGreaterThan(0);
      expect(entry.errorClass).toBe(entry.trace.errorClass);
      expect(['node', 'browser', 'async', 'react']).toContain(entry.source);
    }
  });

  it('tags entries by error class and indexes them', () => {
    expect(DEFAULT_CORPUS.errorClasses).toContain('TypeError');
    expect(DEFAULT_CORPUS.errorClasses).toContain('RangeError');
    expect(DEFAULT_CORPUS.errorClasses).toContain('ReferenceError');
    expect(DEFAULT_CORPUS.errorClasses).toContain('Error');
    // Sorted, distinct.
    const sorted = [...DEFAULT_CORPUS.errorClasses].sort();
    expect(DEFAULT_CORPUS.errorClasses).toEqual(sorted);
    expect(new Set(DEFAULT_CORPUS.errorClasses).size).toBe(DEFAULT_CORPUS.errorClasses.length);

    const typeErrors = DEFAULT_CORPUS.byErrorClass('TypeError');
    expect(typeErrors.length).toBeGreaterThan(0);
    for (const e of typeErrors) expect(e.errorClass).toBe('TypeError');
    expect(DEFAULT_CORPUS.byErrorClass('NoSuchError')).toEqual([]);
  });

  it('drops garbage entries that parse into zero frames', () => {
    const corpus = loadCorpus([
      { source: 'custom', raw: 'TypeError: nope\n    at foo (/a.js:1:2)' },
      { source: 'custom', raw: '' },
      { source: 'custom', raw: '   \n  \n' },
    ]);
    expect(corpus.entries.length).toBe(1);
    expect(corpus.errorClasses).toEqual(['TypeError']);
  });

  it('accepts a custom corpus (plugin surface)', () => {
    const custom: RawTraceEntry[] = [
      {
        source: 'custom',
        raw: 'SyntaxError: Unexpected token\n    at parse (file:///x/y.js:3:4)',
      },
    ];
    const corpus = loadCorpus(custom);
    expect(corpus.entries[0].source).toBe('custom');
    expect(corpus.errorClasses).toEqual(['SyntaxError']);
  });

  it('round-trips corpus entries through formatTrace/parseTrace', () => {
    for (const entry of DEFAULT_CORPUS.entries) {
      const raw = formatTrace(entry.trace);
      const reparsed = parseTrace(raw);
      expect(reparsed.errorClass).toBe(entry.trace.errorClass);
      expect(reparsed.frames).toEqual(entry.trace.frames);
    }
  });
});

describe('seeded generator', () => {
  it('is deterministic: same seed → same traces', () => {
    const a = createGenerator({ seed: 'wave-42' });
    const b = createGenerator({ seed: 'wave-42' });
    const waveA = a.generateWave(10);
    const waveB = b.generateWave(10);
    expect(waveA.map((g) => a.toRaw(g))).toEqual(waveB.map((g) => b.toRaw(g)));
  });

  it('different seeds produce different traces', () => {
    const genA = createGenerator({ seed: 'alpha' });
    const genB = createGenerator({ seed: 'beta' });
    const a = genA.generateWave(8);
    const b = genB.generateWave(8);
    expect(a.map((g) => genA.toRaw(g))).not.toEqual(b.map((g) => genB.toRaw(g)));
  });

  it('emits frames tagged by error class', () => {
    const gen = createGenerator({ seed: 'tagged', corpusRatio: 0 });
    const wave = gen.generateWave(20);
    for (const g of wave) {
      expect(g.errorClass).toBe(g.trace.errorClass);
      expect(g.trace.frames.length).toBeGreaterThan(0);
      expect(g.origin).toBe('synthesized');
      for (const frame of g.trace.frames) {
        expect(typeof frame.fn).toBe('string');
        expect(typeof frame.file).toBe('string');
        expect(frame.line).toBeGreaterThanOrEqual(0);
        expect(frame.col).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('samples the corpus verbatim when corpusRatio is 1', () => {
    const gen = createGenerator({ seed: 'sampled', corpusRatio: 1 });
    const wave = gen.generateWave(5);
    for (const g of wave) {
      expect(g.origin).toBe('corpus');
      expect(DEFAULT_CORPUS.byErrorClass(g.errorClass).length).toBeGreaterThan(0);
    }
  });

  it('mixes corpus and synthesized traces at the default ratio', () => {
    const gen = createGenerator({ seed: 'mixed' });
    const wave = gen.generateWave(40);
    const origins = new Set(wave.map((g) => g.origin));
    expect(origins.has('corpus')).toBe(true);
    expect(origins.has('synthesized')).toBe(true);
  });

  it('produces deeper traces at higher levels', () => {
    const shallow = createGenerator({ seed: 'depth', corpusRatio: 0, level: 1 });
    const deep = createGenerator({ seed: 'depth', corpusRatio: 0, level: 5 });
    const avgFrames = (gen: ReturnType<typeof createGenerator>) => {
      const wave = gen.generateWave(50);
      return wave.reduce((sum, g) => sum + g.trace.frames.length, 0) / wave.length;
    };
    expect(avgFrames(deep)).toBeGreaterThan(avgFrames(shallow));
  });

  it('toRaw round-trips generated traces', () => {
    const gen = createGenerator({ seed: 'roundtrip' });
    for (const g of gen.generateWave(10)) {
      const raw = gen.toRaw(g);
      const reparsed = parseTrace(raw);
      expect(reparsed.errorClass).toBe(g.errorClass);
      expect(reparsed.frames).toEqual(g.trace.frames);
    }
  });

  it('works with a custom corpus', () => {
    const corpus = loadCorpus([
      { source: 'custom', raw: 'SyntaxError: bad\n    at parse (file:///x/y.js:3:4)' },
    ]);
    const gen = createGenerator({ seed: 'custom-corpus', corpus, corpusRatio: 1 });
    const wave = gen.generateWave(3);
    for (const g of wave) {
      expect(g.errorClass).toBe('SyntaxError');
      expect(g.origin).toBe('corpus');
    }
  });

  it('rng.fork is deterministic per label', () => {
    const r1 = createRng('base').fork('wave');
    const r2 = createRng('base').fork('wave');
    const seq1 = Array.from({ length: 5 }, () => r1.next());
    const seq2 = Array.from({ length: 5 }, () => r2.next());
    expect(seq1).toEqual(seq2);
  });
});