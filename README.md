# StackTraceSiege

A browser typing-defense game where descending enemies carry real stack-trace
frames, and your damage scales by how few keystrokes you need — with a bonus
for typing the minimal fix.

## Run it

```bash
npm install
npm run dev      # dev server
npm run build    # type-check + production build into dist/
npm test         # Vitest + happy-dom test suite
npm run bench    # headless performance benchmark (step 12)
```

## Layout

- `src/core/` — pure TypeScript game logic (no DOM, no canvas): reducer,
  seeded RNG, trace parser, corpus, damage math, difficulty curve.
- `src/ui/` — canvas renderer, input capture, HUD.
- `tests/` — Vitest suites (happy-dom environment).

Status: step 6 complete — `src/core/wave.ts` implements the seeded wave
spawner: `createWave({ seed, ... })` owns the enemy lifecycle with spawn
cadence (interval tightens 8% per wave, ±20% deterministic jitter, first
spawn at t = 0), descent (normalized y ∈ [0, 1], speed grows 8% per wave),
and baseline breaches (configurable baseline, breach events carry enemy /
time / wave). `damage`/`kill` remove enemies; `state()` snapshots
{ time, wave, enemies, breaches, kills, spawnCount }; `reset()` re-seeds
everything so a reset replays identically. The conservation law
`breaches + kills + live === spawnCount` holds over long runs. Verified by
`tests/wave.test.ts` (24 tests, including full determinism: same seed +
same ticks → identical states, and different seeds → different waves).

Earlier: step 5 — `src/core/fix.ts` implements minimal-fix
detection: `diffEdit` compares a typed edit against the canonical fix,
`detectFixBonus` awards the Fix Bonus only for the *shortest correct*
edit (correct = equals the fix or one of its alternatives; minimal = no
shorter correct spelling exists), and points scale with the edit distance
between the buggy line and the fix (`FIX_BONUS_BASE + FIX_BONUS_SCALE *
editDistance`). `DEFAULT_FIXES` is a catalog of canonical one-line fixes
tagged by bug class (`== -> ===`, missing `await`, off-by-one, stray `!`),
and `parseFix` builds fixes from raw `buggy => fix | alternatives`
strings. Verified by `tests/fix.test.ts` (24 tests).

Earlier: step 4 — `src/core/damage.ts` implements the
keystroke-efficiency damage formula `damage = BASE_DAMAGE * (frameLength /
charsTyped) * accuracyMultiplier(errors)`: perfect typing yields exactly
BASE_DAMAGE, extra characters strictly reduce damage, and the player's
active zone (`activeZone`) is the keystroke range where damage stays at or
above half of base. Verified by `tests/damage.test.ts` (13 tests).

Earlier: step 3 — `src/core/corpus.ts` loads the bundled corpus of genuine
Node/browser/async/React traces (tagged by error class, garbage entries
dropped, custom corpora supported for plugins); `src/core/rng.ts` provides
the deterministic seeded RNG (xmur3 + mulberry32, `fork` for sub-streams);
`src/core/generator.ts` emits endless waves of frames tagged by error class,
sampling the corpus or synthesizing deeper traces at higher levels.
Verified by `tests/corpus.test.ts` (14 tests).

## Trace parsing

```ts
import { parseTrace } from './src/core/trace';

const trace = parseTrace(`TypeError: x is not a function
    at foo (/app/src/foo.js:12:5)`);
// { errorClass: 'TypeError', message: 'x is not a function',
//   frames: [{ fn: 'foo', file: '/app/src/foo.js', line: 12, col: 5 }] }
```

## Corpus & seeded generation

```ts
import { DEFAULT_CORPUS, createGenerator } from './src/core';

const gen = createGenerator({ seed: 'wave-42', level: 3 });
const wave = gen.generateWave(10); // deterministic for this seed
wave[0].errorClass; // e.g. 'TypeError' — every trace is tagged
wave[0].origin;     // 'corpus' (sampled) or 'synthesized'
gen.toRaw(wave[0]); // raw stack string, round-trips through parseTrace
```

## Damage formula

```ts
import { computeDamage, frameLength, BASE_DAMAGE } from './src/core';

const frame = { fn: 'foo', file: '/app/src/foo.js', line: 12, col: 5 };
computeDamage(frame, frameLength(frame), 0); // === BASE_DAMAGE (perfect typing)
computeDamage(frame, frameLength(frame) + 10, 0); // < BASE_DAMAGE (extra chars dilute)
computeDamage(frame, frameLength(frame), 2); // < perfect (errors multiply down)
```

## Minimal-fix bonus

```ts
import { detectFixBonus, DEFAULT_FIXES, editDistance } from './src/core';

const fix = DEFAULT_FIXES[0]; // { buggy: 'if (x == y) {', fix: 'if (x === y) {' }
detectFixBonus(fix.fix, fix).bonus;      // true  — canonical fix typed
detectFixBonus(fix.buggy, fix).bonus;    // false — wrong edit
// With a shorter alternative correct spelling, only the shortest earns:
const withAlt = { buggy: 'if (x == y){', fix: 'if (x === y){', alternatives: ['if (x===y){'] };
detectFixBonus(withAlt.fix, withAlt).bonus;       // false — not the shortest
detectFixBonus(withAlt.alternatives![0], withAlt).bonus; // true
// Points scale with how much the fix changes the line:
editDistance(fix); // 1  (== -> ===)
```

## Seeded waves

```ts
import { createWave } from './src/core';

const wave = createWave({ seed: 'wave-42', spawnInterval: 1, speed: 0.05 });
wave.tick(1);            // spawns on cadence, descends enemies, returns breaches
wave.state().enemies;    // [{ id, trace, frame, x, y, speed, hp, ... }]
wave.kill(wave.state().enemies[0].id); // true — enemy removed, kills++
wave.reset();            // re-seeds everything: replays identically
```