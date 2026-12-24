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

Status: step 1 scaffold complete — Vite + TypeScript + Vitest + happy-dom,
empty `src/core/` and `src/ui/`, smoke test passing.