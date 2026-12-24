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

Status: step 2 complete — `src/core/trace.ts` defines the `Frame`/`Trace`
types and `parseTrace`/`parseFrame`/`parseLocation`/`formatFrame`/`formatTrace`
for V8-style stack strings (Node, browser `file://`, async, React traces),
with fixture traces in `tests/trace.test.ts`.

## Trace parsing

```ts
import { parseTrace } from './src/core/trace';

const trace = parseTrace(`TypeError: x is not a function
    at foo (/app/src/foo.js:12:5)`);
// { errorClass: 'TypeError', message: 'x is not a function',
//   frames: [{ fn: 'foo', file: '/app/src/foo.js', line: 12, col: 5 }] }
```