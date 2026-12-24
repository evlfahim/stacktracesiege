/**
 * Minimal-fix detection (pure core — no DOM, no canvas).
 *
 * Some enemies are `bug` enemies: they expose a one-line diff (the buggy
 * line and its canonical fix). Typing the fix earns a Fix Bonus — but only
 * when the typed edit is the *shortest correct* edit:
 *
 *   - the typed edit must be correct (equal to the canonical fix), and
 *   - no shorter correct edit may exist (checked against the fix's
 *     `alternatives`, i.e. other correct spellings of the same fix).
 *
 * The bonus scales with how much the fix *changes* the buggy line (its
 * edit distance), so a fix that genuinely repairs the line (adding
 * `await`, replacing `==` with `===`) pays more than one that merely
 * appends a character:
 *
 *   bonus = FIX_BONUS_BASE + FIX_BONUS_SCALE * editDistance(buggy, fix)
 */

/** A one-line diff: the buggy source line and its canonical fix. */
export interface Fix {
  /** The buggy line as it appears in the enemy's source. */
  buggy: string;
  /** The canonical minimal fix for `buggy`. */
  fix: string;
  /**
   * Other correct spellings of the same fix (e.g. `x === y` vs `x===y`).
   * The bonus is only awarded when no alternative is shorter than `fix`.
   */
  alternatives?: string[];
  /** Human-readable label for the bug class, e.g. `== -> ===`. */
  kind?: string;
}

/** Base points awarded for any correct minimal fix. */
export const FIX_BONUS_BASE = 25;

/** Extra points per unit of edit distance between the buggy line and the fix. */
export const FIX_BONUS_SCALE = 5;

/**
 * The shortest correct edit for a fix: the minimum length across the
 * canonical fix and all its alternatives.
 */
export function shortestCorrectEditLength(fix: Fix): number {
  const lengths = [fix.fix.length, ...(fix.alternatives ?? []).map((a) => a.length)];
  return Math.min(...lengths);
}

/**
 * Diffs the typed edit against the canonical fix.
 *
 * @returns `correct` when the typed edit equals the canonical fix,
 *          `wrong` otherwise.
 */
export function diffEdit(typed: string, fix: Fix): { correct: boolean; typed: string; canonical: string } {
  return { correct: typed === fix.fix, typed, canonical: fix.fix };
}

/**
 * Detects whether a typed edit earns the Fix Bonus.
 *
 * The bonus requires BOTH:
 *   1. correctness — the typed edit is a correct spelling of the fix,
 *      i.e. it equals the canonical fix or one of its alternatives;
 *   2. minimality — the typed edit is no longer than any correct edit
 *      (i.e. it is the shortest correct edit).
 *
 * A correct-but-longer edit (e.g. `x === y` when `x===y` is also correct)
 * earns nothing: the game rewards the *shortest* correct edit only.
 */
export function detectFixBonus(typed: string, fix: Fix): {
  bonus: boolean;
  correct: boolean;
  minimal: boolean;
  points: number;
} {
  const correct = typed === fix.fix || (fix.alternatives ?? []).includes(typed);
  const minimal = typed.length <= shortestCorrectEditLength(fix);
  const bonus = correct && minimal;
  const points = bonus ? FIX_BONUS_BASE + FIX_BONUS_SCALE * editDistance(fix) : 0;
  return { bonus, correct, minimal, points };
}

/**
 * Computes the Fix Bonus points for a correct minimal edit.
 * Convenience wrapper mirroring `computeDamage` for the HUD.
 */
export function fixBonusPoints(fix: Fix): number {
  return FIX_BONUS_BASE + FIX_BONUS_SCALE * editDistance(fix);
}

/**
 * The edit-distance weight of a fix: how much the fix *changes* the buggy
 * line, measured as the total characters inserted + deleted by a minimal
 * edit script. This rewards fixes that genuinely repair the line (adding
 * `await`, replacing `==` with `===`) rather than merely appending to it.
 */
export function editDistance(fix: Fix): number {
  const a = fix.buggy;
  const b = fix.fix;
  const n = a.length;
  const m = b.length;
  // Rolling Levenshtein row.
  let prev = Array.from({ length: m + 1 }, (_, j) => j);
  for (let i = 1; i <= n; i++) {
    const curr = new Array<number>(m + 1);
    curr[0] = i;
    for (let j = 1; j <= m; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    prev = curr;
  }
  return prev[m];
}

/**
 * The bundled catalog of canonical one-line fixes, tagged by bug class.
 * The generator (step 6+) samples from this catalog when spawning `bug`
 * enemies; plugins may supply their own via `createSiege`.
 */
export const DEFAULT_FIXES: readonly Fix[] = [
  { buggy: 'if (x == y) {', fix: 'if (x === y) {', kind: '== -> ===' },
  { buggy: 'if (x == y){', fix: 'if (x===y){', kind: '== -> === (tight)' },
  { buggy: 'await getData()', fix: 'await getData();', kind: 'missing semicolon' },
  { buggy: 'getData()', fix: 'await getData()', kind: 'missing await' },
  { buggy: 'items[i + 1]', fix: 'items[i]', kind: 'off-by-one index' },
  { buggy: 'if (!x !== y) {', fix: 'if (!x) {', kind: 'stray !' },
  { buggy: 'for (let i = 0; i <= n; i++) {', fix: 'for (let i = 0; i < n; i++) {', kind: 'off-by-one bound' },
  { buggy: 'return x = y;', fix: 'return x === y;', kind: '= -> ===' },
  { buggy: 'setTimeout(fn, 1000)', fix: 'setTimeout(fn, 1000);', kind: 'missing semicolon' },
  { buggy: 'const r = fetch(url).json()', fix: 'const r = await fetch(url).json()', kind: 'missing await' },
];

/**
 * Builds a Fix from a raw one-line diff string of the form
 * `buggy => fix` (optionally with `alternatives` appended after `|`).
 * Returns null when the string is malformed.
 */
export function parseFix(raw: string): Fix | null {
  const [main, alts] = raw.split('|');
  const arrow = main.indexOf('=>');
  if (arrow < 0) return null;
  const buggy = main.slice(0, arrow).trim();
  const fix = main.slice(arrow + 2).trim();
  if (buggy === '' || fix === '') return null;
  const alternatives = alts
    ? alts
        .split(',')
        .map((a) => a.trim())
        .filter((a) => a !== '')
    : undefined;
  return { buggy, fix, ...(alternatives ? { alternatives } : {}) };
}