# Changelog

## 0.1.0

Initial release.

- Real stack-trace frames as targets: parser for raw stack strings (`{fn, file, line, col}`), bundled corpus of genuine Node/browser errors, and a seeded generator tagged by error class.
- Keystroke-efficiency damage: `damage = base * (frameLength / charsTyped) * accuracyMultiplier(errors)`.
- Minimal-fix bonus for `bug` enemies: shortest correct edit earns `25 + 5 * editDistance`.
- Focus meter / Overclock burst: sustained correct typing (40+ chars, no error) charges a 2× damage window; cannot fire from a single isolated word.
- Deterministic seeded RNG; every wave reproducible and shareable as a seed string.
- Pure core (`src/core/`) / thin UI (`src/ui/`): whole game is a reducer over state.
- Difficulty curve: wave depth and frame length scale with level.
- Live damage preview and per-frame accuracy HUD.
- Keyboard-only play, pause, reduced-motion mode, mute-able WebAudio click track.
- Headless 60fps benchmark at 40 enemies.
- Plugin surface: `createSiege({ mount, corpus, rng, onScore })`, `plugin.json`, example custom-corpus adapter, `scripts/check-plugin.mjs`.
