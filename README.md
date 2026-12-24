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

Status: step 4 complete — `src/core/damage.ts` implements the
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