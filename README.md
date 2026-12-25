# StackTraceSiege

A browser typing-defense game where descending enemies carry real stack-trace frames — and your damage scales by how few keystrokes you need, with a bonus for typing the minimal fix.

![Desktop screenshot](docs/screenshots/desktop.png)
![Mobile screenshot](docs/screenshots/mobile.png)

## Why it's better than the alternatives

| Alternative | What it does | What StackTraceSiege adds |
|---|---|---|
| ZType / typing games | Random words, no meaning behind the string | Real stack-trace frames from genuine Node/browser errors — the string you type is a real `at fn (file:line:col)` frame |
| Typing-practice sites | Drills with no state, stakes, or feedback loop | A live defense game: descending enemies, breach pressure, lives, and a score that rewards efficiency |
| Sentry's web UI | Rich traces, zero interactivity | Traces become the *gameplay* — you type them to fire |
| Generic "type to shoot" games | Lorem-ipsum targets | Real trace corpus + seeded generator, keystroke-efficiency damage, and a minimal-fix bonus |

## Features

- **Real stack-trace frames as targets** — parsed from a bundled corpus of genuine Node/browser errors (TypeError, RangeError, async rejections, React render traces) plus a seeded generator for endless waves.
- **Keystroke-efficiency damage** — `damage = base * (frameLength / charsTyped) * accuracyMultiplier`, so a clean short frame is worth more than a long mangled one.
- **Minimal-fix bonus** — `bug` enemies expose a one-line diff (`==`→`===`, missing `await`, off-by-one index, stray `!`); typing the shortest correct edit grants a Fix Bonus and a bigger score multiplier.
- **Focus meter / Overclock** — sustained correct keystrokes (40+ chars, no error) charge a 2× damage burst; it cannot fire from a single isolated word.
- **Deterministic seeded RNG** — every wave is reproducible and shareable as a seed string.
- **Pure core / thin UI** — the whole game is a reducer over state; it renders identically on canvas, DOM, or a headless test harness.
- **Difficulty curve** — wave depth and frame length scale with level, not just enemy speed.
- **Live damage preview & per-frame accuracy HUD** — see the cost of every extra character.
- **Keyboard-only play** — pause, reduced-motion mode, mute-able WebAudio click track (no asset downloads).
- **Headless benchmark** — asserts 60fps with 40 live enemies.

## Install & run

```bash
npm install
npm run dev      # dev server
npm run build    # type-check + production build into dist/
npm run preview  # serve the production build
```

## How to play

- Type the frame text shown on the targeted enemy (`at fn (file:line:col)`).
- `Enter` submits the current target; `Space`/`P` pauses; `R` resets; `M` mutes.
- `bug` enemies expose a one-line diff. After the frame is cleared you type the fix; the shortest correct edit earns the Fix Bonus.
- Sustained correct typing (40+ chars, no error) charges Overclock — a 2× damage window that cannot fire from a single isolated short word.

## Scoring formula

```
damage = BASE_DAMAGE * (frameLength / charsTyped) * accuracyMultiplier(errors)
accuracyMultiplier(errors) = 1 / (1 + 0.15 * errors)
```

- `BASE_DAMAGE = 10` — perfect typing (charsTyped === frameLength, 0 errors) yields exactly 10.
- Extra characters strictly reduce damage (efficiency ratio < 1).
- Errors multiply damage down.
- Kills add `KILL_BONUS = 5`; overclocked kills multiply damage by `OVERCLOCK_MULTIPLIER = 2`.
- Fix Bonus (shortest correct edit only): `25 + 5 * editDistance(buggy, fix)`.
- Score is monotonically non-decreasing.

## Seed sharing

Every run is deterministic from a seed string (default `'siege'`). The same seed + the same action sequence replays identically — wave spawns, enemy descents, fix assignment, and RNG sub-streams all derive from it. The seed is exposed on `state.seed` / `game.seed`, so a run can be shared by handing out the string.

## Testing & benchmark

```bash
npm test                          # full suite (Vitest + happy-dom)
npx vitest run tests/trace.test.ts  # single file
npm run bench                     # headless 60fps benchmark (40 enemies)
node scripts/check-plugin.mjs     # plugin surface check
```

## Becoming a plugin

Core logic lives in `src/core/` (pure TS, no DOM, no canvas) and the UI in `src/ui/`. The package exports `createSiege({ mount, corpus, rng, onScore })` returning `{ state, type, submit, tick, destroy }`, so a plugin only supplies a mount node, a trace corpus (e.g. live Sentry issues) and a renderer — the same core can be wrapped as a Jarvis panel, a VS Code webview, or a headless scoring bot.

```ts
import { createSiege } from './src/plugin';

const siege = createSiege({ mount: document.getElementById('game') });
siege.tick(1 / 60);
siege.type('a');
```

`plugin.json` describes the entry, exports, capabilities and permissions; `examples/custom-corpus.ts` feeds a custom corpus; `scripts/check-plugin.mjs` validates the manifest, compiles the entry and runs the headless factory.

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

Difficulty scales with level: deeper levels produce deeper traces (more frames) and longer frames (extra path segments appended to file paths, capped at +4). The wave spawner tracks `baseLevel + wave - 1` as the generator level on every spawn.

## Focus / Overclock

- Each correct keystroke adds 1 charge; each error subtracts 2; idle decay is 0.5/s.
- At 40 charge the Overclock burst fires once (2× damage for 5s) and the meter resets.
- Words shorter than 6 characters bank their charge when completed instead of counting toward the threshold — so a lone short word can never fire Overclock; sustained typing across many words is required.

## Minimal-fix bonus

```ts
import { detectFixBonus, DEFAULT_FIXES } from './src/core';

const fix = DEFAULT_FIXES[0]; // { buggy: 'if (x == y) {', fix: 'if (x === y) {' }
detectFixBonus(fix.fix, fix).bonus;   // true  — canonical fix typed
detectFixBonus(fix.buggy, fix).bonus; // false — wrong edit
```

The bonus is awarded only for the *shortest correct* edit (correct = equals the fix or one of its alternatives; minimal = no shorter correct spelling exists).
