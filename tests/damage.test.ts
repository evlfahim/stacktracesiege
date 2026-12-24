import { describe, expect, it } from 'vitest';
import {
  BASE_DAMAGE,
  activeZone,
  accuracyMultiplier,
  computeDamage,
  damagePreview,
  frameLength,
} from '../src/core/damage';
import { parseTrace } from '../src/core/trace';

const TRACE = parseTrace(`TypeError: x is not a function
    at foo (/app/src/foo.js:12:5)
    at bar (/app/src/bar.js:34:10)`);

const frame = TRACE.frames[0]; // at foo (/app/src/foo.js:12:5)

describe('frameLength', () => {
  it('equals the length of the canonical frame rendering', () => {
    expect(frameLength(frame)).toBe('at foo (/app/src/foo.js:12:5)'.length);
  });

  it('is positive for every frame in the fixture trace', () => {
    for (const f of TRACE.frames) {
      expect(frameLength(f)).toBeGreaterThan(0);
    }
  });
});

describe('computeDamage — active zone', () => {
  it('yields exactly BASE_DAMAGE for a perfect typing', () => {
    expect(computeDamage(frame, frameLength(frame), 0)).toBe(BASE_DAMAGE);
  });

  it('exceeds the threshold inside the player active zone', () => {
    // The active zone is [1, frameLength]; every keystroke count in it
    // with zero errors must deal at least half of base damage.
    const zone = activeZone(frame);
    const threshold = BASE_DAMAGE / 2;
    for (let typed = zone.min; typed <= zone.max; typed++) {
      const dmg = computeDamage(frame, typed, 0);
      expect(dmg).toBeGreaterThanOrEqual(threshold);
    }
    // And the zone's upper bound (perfect typing) hits the full base.
    expect(computeDamage(frame, zone.max, 0)).toBeGreaterThanOrEqual(BASE_DAMAGE);
  });

  it('deals more than half base damage for typical in-zone typing', () => {
    // A realistic mid-zone attempt: typing most of the frame with 1 error.
    const dmg = computeDamage(frame, frameLength(frame) - 2, 1);
    expect(dmg).toBeGreaterThan(BASE_DAMAGE * 0.5);
  });
});

describe('computeDamage — extra characters strictly reduce damage', () => {
  it('is strictly decreasing in charsTyped', () => {
    for (let typed = 1; typed < 60; typed++) {
      const a = computeDamage(frame, typed, 0);
      const b = computeDamage(frame, typed + 1, 0);
      expect(b).toBeLessThan(a);
    }
  });

  it('is strictly decreasing in charsTyped even with errors', () => {
    for (let typed = 1; typed < 60; typed++) {
      const a = computeDamage(frame, typed, 3);
      const b = computeDamage(frame, typed + 1, 3);
      expect(b).toBeLessThan(a);
    }
  });

  it('is strictly decreasing in errors', () => {
    const typed = frameLength(frame);
    for (let e = 0; e < 10; e++) {
      expect(computeDamage(frame, typed, e + 1)).toBeLessThan(computeDamage(frame, typed, e));
    }
  });
});

describe('computeDamage — formula and purity', () => {
  it('matches the documented formula', () => {
    const typed = frameLength(frame) + 5;
    const errors = 2;
    const expected = BASE_DAMAGE * (frameLength(frame) / typed) * (1 / (1 + 0.15 * errors));
    expect(computeDamage(frame, typed, errors)).toBeCloseTo(expected, 10);
  });

  it('clamps charsTyped below 1 and negative errors', () => {
    expect(computeDamage(frame, 0, 0)).toBe(computeDamage(frame, 1, 0));
    expect(computeDamage(frame, 5, -3)).toBe(computeDamage(frame, 5, 0));
  });

  it('is deterministic (pure)', () => {
    const a = computeDamage(frame, 20, 1);
    const b = computeDamage(frame, 20, 1);
    expect(a).toBe(b);
  });

  it('damagePreview mirrors computeDamage', () => {
    expect(damagePreview(frame, 17, 2)).toBe(computeDamage(frame, 17, 2));
  });
});

describe('accuracyMultiplier', () => {
  it('is 1 with no errors and strictly decreasing afterwards', () => {
    expect(accuracyMultiplier(0)).toBe(1);
    expect(accuracyMultiplier(1)).toBeLessThan(1);
    expect(accuracyMultiplier(2)).toBeLessThan(accuracyMultiplier(1));
  });
});