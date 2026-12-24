import { describe, expect, it } from 'vitest';

import {
  DEFAULT_FIXES,
  FIX_BONUS_BASE,
  FIX_BONUS_SCALE,
  diffEdit,
  detectFixBonus,
  editDistance,
  fixBonusPoints,
  parseFix,
  shortestCorrectEditLength,
  type Fix,
} from '../src/core/fix';

describe('diffEdit', () => {
  it('marks an exact match as correct', () => {
    const fix: Fix = { buggy: 'if (x == y) {', fix: 'if (x === y) {' };
    const d = diffEdit('if (x === y) {', fix);
    expect(d.correct).toBe(true);
    expect(d.typed).toBe('if (x === y) {');
    expect(d.canonical).toBe('if (x === y) {');
  });

  it('marks a near-miss as wrong', () => {
    const fix: Fix = { buggy: 'if (x == y) {', fix: 'if (x === y) {' };
    expect(diffEdit('if (x == y) {', fix).correct).toBe(false);
    expect(diffEdit('if (x ==== y) {', fix).correct).toBe(false);
    expect(diffEdit('if (x === y){', fix).correct).toBe(false); // spacing differs
    expect(diffEdit('', fix).correct).toBe(false);
  });

  it('is pure: repeated calls give the same result', () => {
    const fix: Fix = { buggy: 'getData()', fix: 'await getData()' };
    const a = diffEdit('await getData()', fix);
    const b = diffEdit('await getData()', fix);
    expect(a).toEqual(b);
  });
});

describe('shortestCorrectEditLength', () => {
  it('is the fix length when there are no alternatives', () => {
    const fix: Fix = { buggy: 'getData()', fix: 'await getData()' };
    expect(shortestCorrectEditLength(fix)).toBe(fix.fix.length);
  });

  it('is the minimum across fix and alternatives', () => {
    const fix: Fix = { buggy: 'if (x == y){', fix: 'if (x === y){', alternatives: ['if (x===y){'] };
    expect(shortestCorrectEditLength(fix)).toBe('if (x===y){'.length);
    expect(shortestCorrectEditLength(fix)).toBeLessThan(fix.fix.length);
  });
});

describe('detectFixBonus', () => {
  const strictEq: Fix = { buggy: 'if (x == y) {', fix: 'if (x === y) {' };

  it('awards the bonus for the canonical fix', () => {
    const r = detectFixBonus('if (x === y) {', strictEq);
    expect(r.correct).toBe(true);
    expect(r.minimal).toBe(true);
    expect(r.bonus).toBe(true);
    expect(r.points).toBeGreaterThan(0);
  });

  it('awards no bonus for a wrong edit', () => {
    const r = detectFixBonus('if (x == y) {', strictEq);
    expect(r.correct).toBe(false);
    expect(r.bonus).toBe(false);
    expect(r.points).toBe(0);
  });

  it('awards no bonus for a correct-but-longer edit (not the shortest)', () => {
    const fix: Fix = {
      buggy: 'if (x == y){',
      fix: 'if (x === y){',
      alternatives: ['if (x===y){'], // shorter correct spelling exists
    };
    const r = detectFixBonus('if (x === y){', fix);
    expect(r.correct).toBe(true);
    expect(r.minimal).toBe(false); // a shorter correct edit exists
    expect(r.bonus).toBe(false);
    expect(r.points).toBe(0);
  });

  it('awards the bonus when the typed edit IS the shortest alternative', () => {
    const fix: Fix = {
      buggy: 'if (x == y){',
      fix: 'if (x === y){',
      alternatives: ['if (x===y){'],
    };
    const r = detectFixBonus('if (x===y){', fix);
    expect(r.correct).toBe(true);
    expect(r.minimal).toBe(true);
    expect(r.bonus).toBe(true);
  });

  it('scales points with the edit distance between buggy line and fix', () => {
    const tiny: Fix = { buggy: 'if (x == y) {', fix: 'if (x === y) {' }; // edit distance 1
    const big: Fix = { buggy: 'const r = fetch(url).json()', fix: 'const r = await fetch(url).json()' }; // edit distance 6
    expect(editDistance(tiny)).toBe(1);
    expect(editDistance(big)).toBe(6);
    const tinyPts = detectFixBonus(tiny.fix, tiny).points;
    const bigPts = detectFixBonus(big.fix, big).points;
    expect(tinyPts).toBe(FIX_BONUS_BASE + FIX_BONUS_SCALE * 1);
    expect(bigPts).toBe(FIX_BONUS_BASE + FIX_BONUS_SCALE * 6);
    expect(bigPts).toBeGreaterThan(tinyPts);
  });

  it('clamps to the base bonus when the fix equals the buggy line', () => {
    const fix: Fix = { buggy: 'x', fix: 'x' }; // edit distance 0
    const r = detectFixBonus(fix.fix, fix);
    expect(r.bonus).toBe(true);
    expect(r.points).toBe(FIX_BONUS_BASE);
  });

  it('awards no bonus when the typed edit is not a correct spelling', () => {
    const fix: Fix = { buggy: 'if (x == y) {', fix: 'if (x === y) {' };
    const r = detectFixBonus('if (x == y) {', fix); // the buggy line itself
    expect(r.correct).toBe(false);
    expect(r.bonus).toBe(false);
    expect(r.points).toBe(0);
  });

  it('never goes below the base bonus for a correct minimal edit', () => {
    for (const fix of DEFAULT_FIXES) {
      const r = detectFixBonus(fix.fix, fix);
      expect(r.bonus).toBe(true);
      expect(r.points).toBeGreaterThanOrEqual(FIX_BONUS_BASE);
    }
  });

  it('is deterministic across repeated calls', () => {
    const fix = DEFAULT_FIXES[0];
    expect(detectFixBonus(fix.fix, fix)).toEqual(detectFixBonus(fix.fix, fix));
  });
});

describe('fixBonusPoints', () => {
  it('matches the formula for every catalog fix', () => {
    for (const fix of DEFAULT_FIXES) {
      expect(fixBonusPoints(fix)).toBe(FIX_BONUS_BASE + FIX_BONUS_SCALE * editDistance(fix));
    }
  });

  it('equals the base bonus when buggy and fix are identical', () => {
    const fix: Fix = { buggy: 'x', fix: 'x' };
    expect(fixBonusPoints(fix)).toBe(FIX_BONUS_BASE);
  });
});

describe('editDistance', () => {
  it('is zero for identical strings', () => {
    expect(editDistance({ buggy: 'abc', fix: 'abc' })).toBe(0);
  });

  it('counts insertions, deletions and substitutions', () => {
    expect(editDistance({ buggy: 'kitten', fix: 'sitting' })).toBe(3);
    expect(editDistance({ buggy: '', fix: 'abc' })).toBe(3);
    expect(editDistance({ buggy: 'abc', fix: '' })).toBe(3);
    expect(editDistance({ buggy: 'x = y', fix: 'x === y' })).toBe(2); // == -> ===
  });

  it('is symmetric', () => {
    const fix: Fix = { buggy: 'getData()', fix: 'await getData()' };
    expect(editDistance(fix)).toBe(editDistance({ buggy: fix.fix, fix: fix.buggy }));
  });
});

describe('DEFAULT_FIXES catalog', () => {
  it('is non-empty and every entry has a buggy line and a fix', () => {
    expect(DEFAULT_FIXES.length).toBeGreaterThan(0);
    for (const fix of DEFAULT_FIXES) {
      expect(fix.buggy.length).toBeGreaterThan(0);
      expect(fix.fix.length).toBeGreaterThan(0);
      expect(fix.buggy).not.toBe(fix.fix); // a fix must actually change something
    }
  });

  it('covers the headline bug classes', () => {
    const kinds = DEFAULT_FIXES.map((f) => f.kind ?? '');
    expect(kinds.some((k) => k.includes('==='))).toBe(true); // == -> ===
    expect(kinds.some((k) => k.includes('await'))).toBe(true); // missing await
    expect(kinds.some((k) => k.includes('off-by-one'))).toBe(true); // off-by-one
    expect(kinds.some((k) => k.includes('!'))).toBe(true); // stray !
  });
});

describe('parseFix', () => {
  it('parses a simple diff', () => {
    const fix = parseFix('if (x == y) { => if (x === y) {');
    expect(fix).not.toBeNull();
    expect(fix!.buggy).toBe('if (x == y) {');
    expect(fix!.fix).toBe('if (x === y) {');
    expect(fix!.alternatives).toBeUndefined();
  });

  it('parses alternatives after |', () => {
    const fix = parseFix('if (x == y){ => if (x === y){ | if (x===y){');
    expect(fix!.alternatives).toEqual(['if (x===y){']);
  });

  it('returns null for malformed input', () => {
    expect(parseFix('no arrow here')).toBeNull();
    expect(parseFix('=> fix only')).toBeNull();
    expect(parseFix('buggy =>')).toBeNull();
    expect(parseFix('')).toBeNull();
  });
});