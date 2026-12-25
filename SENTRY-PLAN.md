# StackTraceSiege

> A browser typing-defense game where descending enemies carry real stack-trace frames, and your damage scales by how few keystrokes you need — with a bonus for typing the minimal fix.

Task: StackTraceSiege: browser typing defense where enemies carry real stack-trace frames you type to fire, damage scaled by fewest characters and a bonus for the minimal fix; better than ZType/typing games by using real trace fragments and rewarding the shortest correct edit #game #web _(idea from Jarvis)_

## Why it is better than what exists
- ZType (random words, no meaning behind the string)
- Typing-practice sites (drills with no state, stakes, or feedback loop)
- Sentry's web UI (rich traces, zero interactivity)
- Generic 'type to shoot' games with lorem-ipsum targets

## Features
- Real stack-trace frames as targets: parsed from a bundled corpus of genuine Node/browser errors (TypeError, RangeError, async rejections, React render traces) plus a seeded generator for endless waves
- Keystroke-efficiency damage: damage = base * (frameLength / charsTyped) * accuracyMultiplier, so a clean short frame is worth more than a long mangled one
- Minimal-fix bonus: 'bug' enemies expose a one-line diff (`==`→`===`, missing `await`, off-by-one index, stray `!`); typing the shortest correct edit grants a Fix Bonus and a bigger score multiplier
- Focus meter: sustained correct keystrokes (40+ chars, no error) charge an Overclock burst — it cannot fire from a single isolated word, verified across seeds
- Deterministic seeded RNG so every wave is reproducible, shareable as a seed string, and testable
- Pure core / thin UI: the whole game is a reducer over state, so it renders identically on canvas, DOM, or a headless test harness
- Difficulty curve driven by trace depth and frame length, not just enemy speed — harder waves genuinely ask for longer, denser traces
- Live damage preview and per-frame accuracy HUD so the player can see the cost of every extra character
- Keyboard-only play, pause, reduced-motion mode, and a mute-able WebAudio click track (no asset downloads)
- Headless benchmark asserting 60fps with 40 live enemies

## Stack
TypeScript + Node 20, Vite for dev/build, Vitest + happy-dom for tests, Canvas 2D for rendering. Zero runtime dependencies, no paid services, runs offline.

## Becoming a plugin
Core logic lives in `src/core/` (pure TS, no DOM, no canvas) and the UI in `src/ui/`. The package exports `createSiege({ mount, corpus, rng, onScore })` returning `{ state, type, submit, tick, destroy }`, so a plugin only supplies a mount node, a trace corpus (e.g. live Sentry issues) and a renderer — the same core can be wrapped as a Jarvis panel, a VS Code webview, or a headless scoring bot.

## Steps
- [x] 1. Scaffold the project: `npm create vite` with TypeScript, add Vitest + happy-dom, create empty `src/core/` and `src/ui/`, and land a smoke test — verify with `npm test`
- [x] 2. Define the frame/trace types and a parser that turns raw stack strings into `{fn, file, line, col}` frames, with fixture traces — verify with `npx vitest run tests/trace.test.ts`
- [x] 3. Build the trace corpus loader plus a seeded generator that emits frames tagged by error class — verify with `npm test -- corpus`
- [x] 4. Implement `computeDamage(frame, charsTyped, errors)` in pure TS — verify with a test asserting damage inside the player's active zone exceeds a threshold and that extra characters strictly reduce it
- [x] 5. Implement minimal-fix detection: diff the typed edit against the canonical fix and award the bonus only for the shortest correct edit — verify with `npx vitest run tests/fix.test.ts`
- [x] 6. Implement the seeded RNG and the wave spawner (spawn cadence, descent, baseline breach) — verify with `npx vitest run tests/wave.test.ts`
- [x] 7. Debug the `word()` method in `src/core/focus.ts`: add temporary console.log inside `word()` to print `wordLength`, `wordLiveCharge`, and `minWordLength`, clear vitest cache (`rm -rf node_modules/.vite`), run `npx vitest run tests/focus.test.ts` and inspect output to confirm which branch executes and why `wordCharge` stays 0 — verify by seeing the log output and understanding the root cause
- [x] 8. Fix the banking logic in `word()` based on the debug findings: ensure `wordLength` is properly tracked and `wordLiveCharge` is correctly subtracted at word completion, then fix the two failing tests (`honors custom options` and `sustained typing across many words`) by correcting their expected values or the implementation — verify with `npx vitest run tests/focus.test.ts` showing all 16 tests passing
- [x] 9. Run the full test suite `npm test` to confirm the focus meter changes don't break any other tests (especially wave, reducer, damage tests), and verify the 5-seed simulation still passes showing bursts fire deterministically and never from a single isolated word — verify by seeing all tests pass with no regressions
- [x] 10. Fix ensureTarget() in src/core/reducer.ts so it sets targetId when spawning a new enemy, then run `npx vitest run tests/reducer.test.ts` and fix the resulting failures (including the doTick breach test expectations) until the suite passes
- [x] 11. Run the monotonic-score property test and the full reducer suite (`npx vitest run tests/reducer.test.ts`), confirming hp/score/lives invariants hold across the property test
- [ ] 12. Run the full test suite `npm test` to confirm the reducer changes don't regress wave/focus/damage/fix/corpus/trace tests, then mark step 10 complete in SENTRY-PLAN.md and commit
- [ ] 13. Build the canvas renderer and input capture bound to the reducer, with the damage-preview HUD — verify with `npm run build` and a happy-dom mount test
- [ ] 14. Add the difficulty curve so wave depth and frame length scale with level — verify with `npx vitest run tests/difficulty.test.ts` asserting monotonic increase
- [ ] 15. Add keyboard-only accessibility, pause, reduced-motion, and WebAudio feedback — verify with `npx vitest run tests/a11y.test.ts`
- [ ] 16. Add a headless performance benchmark — verify with `npm run bench` asserting 60fps at 40 enemies
- [ ] 17. Wire the plugin surface: `createSiege()` factory, `plugin.json`, and an example adapter that feeds a custom corpus — verify with `node scripts/check-plugin.mjs`
- [ ] 18. Write the README with run instructions, the scoring formula, seed sharing, and how to wrap the core as a plugin — verify with `npm test && npm run build && ls dist`
