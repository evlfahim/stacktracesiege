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
npm run bench    # headless performance benchmark (60fps @ 40 enemies)
```

## How to play

- Type the frame text shown on the targeted enemy (`at fn (file:line:col)`).
- `Enter` submits the current target; `Space`/`P` pauses; `R` resets; `M` mutes.
- `bug` enemies expose a one-line diff (`==`→`===`, missing `await`, off-by-one,
  stray `!`). After the frame is cleared you type the fix; the shortest correct
  edit earns the Fix Bonus.
- Sustained correct typing (40+ chars, no error) charges the Overclock burst —
  a 2× damage window that cannot fire from a single isolated short word.

## Scoring formula

Damage per frame:

```
damage = BASE_DAMAGE * (frameLength / charsTyped) * accuracyMultiplier(errors)
accuracyMultiplier(errors) = 1 / (1 + 0.15 * errors)
```

- `BASE_DAMAGE = 10` — perfect typing (charsTyped === frameLength, 0 errors)
  yields exactly 10.
- Extra characters strictly reduce damage (efficiency ratio < 1).
- Errors multiply damage down.
- Kills add `KILL_BONUS = 5`; overclocked kills multiply damage by
  `OVERCLOCK_MULTIPLIER = 2`.
- Fix Bonus (shortest correct edit only): `FIX_BONUS_BASE + FIX_BONUS_SCALE * editDistance`
  = `25 + 5 * editDistance(buggy, fix)`.
- Score is monotonically non-decreasing.

## Seed sharing

Every run is deterministic from a seed string (default `'siege'`). The same
seed + the same action sequence replays identically — wave spawns, enemy
descents, fix assignment, and RNG sub-streams all derive from it.

```ts
import { createGame } from './src/core';

const game = createGame({ seed: 'wave-42' });
// share 'wave-42' with a friend: identical waves, identical outcomes
```

The seed is exposed on the state (`state.seed`) and on the game handle
(`game.seed`), so it can be copied into a shareable link or log line.

## Layout

- `src/core/` — pure TypeScript game logic (no DOM, no canvas): reducer,
  seeded RNG, trace parser, corpus, generator, damage math, focus meter,
  minimal-fix detection, wave spawner, difficulty curve.
- `src/ui/` — canvas renderer, input capture, WebAudio click track, a11y
  announcer, main entry.
- `src/plugin/` — `createSiege()` plugin factory.
- `tests/` — Vitest suites (happy-dom environment).
- `bench/` — headless 60fps benchmark.

## Wrapping the core as a plugin

The core is pure and DOM-free; the plugin surface wires it to a mount node.
A plugin supplies only a mount element, an optional corpus, an optional RNG,
and an optional `onScore` callback:

```ts
import { createSiege } from './src/plugin';

const siege = createSiege({
  mount: document.getElementById('app')!,
  corpus: myRawTraceEntries,   // optional — e.g. live Sentry issues
  seed: 'wave-42',
  onScore: (score, state) => console.log('score', score),
});

siege.type('a');   // feed a keystroke
siege.submit();    // submit the current target
siege.tick(0.016); // advance the simulation
siege.destroy();   // tear down listeners, audio, rAF
```

Headless mode (no mount) runs the core with no DOM — useful for scoring bots:

```ts
const siege = createSiege({ headless: true, seed: 'bot-1' });
```

`plugin.json` describes the package (entry, exports, capabilities, permissions,
example). `node scripts/check-plugin.mjs` validates it, compiles the entry, and
runs the example adapter. See `examples/custom-corpus.ts` for a full example
feeding a custom corpus.

## Trace parsing

```ts
import { parseTrace } from './src/core';

const trace = parseTrace(`TypeError: x is not a function
    at foo (/app/src/foo.js:12:5)`);
// { errorClass: 'TypeError', message: 'x is not a function',
//   frames: [{ fn: 'foo', file: '/app/src/foo.js', line: 12, col: 5 }] }
```

## Seeded waves & difficulty

```ts
import { createWave, createGenerator } from './src/core';

const wave = createWave({ seed: 'wave-42', spawnInterval: 1, speed: 0.05 });
wave.tick(1);
wave.state().enemies; // [{ id, trace, frame, x, y, speed, hp, ... }]
wave.kill(wave.state().enemies[0].id);
wave.reset(); // re-seeds: replays identically
```

Difficulty scales with level: deeper levels produce deeper traces (more frames)
and longer frames (extra path segments appended to file paths, capped at +4).
The wave spawner tracks `baseLevel + wave - 1` as the generator level on every
spawn.

## Focus / Overclock

- Each correct keystroke adds 1 charge; each error subtracts 2; idle decay is
  0.5/s.
- At 40 charge the Overclock burst fires once (2× damage for 5s) and the meter
  resets.
- Words shorter than 6 characters bank their charge when completed instead of
  counting toward the threshold — so a lone short word can never fire Overclock;
  sustained typing across many words is required.

## Minimal-fix bonus

```ts
import { detectFixBonus, DEFAULT_FIXES } from './src/core';

const fix = DEFAULT_FIXES[0]; // { buggy: 'if (x == y) {', fix: 'if (x === y) {' }
detectFixBonus(fix.fix, fix).bonus;   // true  — canonical fix typed
detectFixBonus(fix.buggy, fix).bonus; // false — wrong edit
```

The bonus is awarded only for the *shortest correct* edit (correct = equals the
fix or one of its alternatives; minimal = no shorter correct spelling exists).

## Testing & benchmark

```bash
npm test                          # full suite
npx vitest run tests/trace.test.ts  # single file
npm run bench                     # headless 60fps benchmark (40 enemies)
node scripts/check-plugin.mjs     # plugin surface check
```
