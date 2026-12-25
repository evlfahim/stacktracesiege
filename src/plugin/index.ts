/**
 * Plugin surface for StackTraceSiege.
 *
 * `createSiege()` wires the pure core (reducer + seeded RNG + corpus) to a
 * thin UI layer. A plugin only supplies:
 *   - `mount`   — a DOM element to render into (canvas + HUD), or a custom
 *                 renderer via `render`;
 *   - `corpus`  — optional raw trace entries (e.g. live Sentry issues);
 *   - `rng`     — optional deterministic RNG (defaults to the seeded one);
 *   - `onScore` — optional callback fired whenever the score changes.
 *
 * The returned handle exposes `state`, `type`, `submit`, `tick` and
 * `destroy`, so the same core can be wrapped as a Jarvis panel, a VS Code
 * webview, or a headless scoring bot.
 */

import { createGame, type Game, type GameOptions, type GameState } from '../core/reducer';
import { loadCorpus, DEFAULT_CORPUS, type Corpus, type RawTraceEntry } from '../core/corpus';
import { createRng, type Rng } from '../core/rng';
import { createRenderer, type Renderer } from '../ui/renderer';
import { createInput, type InputHandle } from '../ui/input';
import { createAudio, type AudioHandle } from '../ui/audio';
import { createAnnouncer, isReducedMotion, statusAnnouncement, type Announcer } from '../ui/a11y';

/** Options for `createSiege`. */
export interface SiegeOptions extends Omit<GameOptions, 'corpus'> {
  /** DOM element to mount into. Required unless `render` is supplied. */
  mount?: HTMLElement;
  /** Custom corpus (raw trace entries). Defaults to the bundled corpus. */
  corpus?: readonly RawTraceEntry[];
  /** Pre-loaded corpus (alternative to `corpus`). */
  loadedCorpus?: Corpus;
  /** Deterministic RNG (defaults to the seeded RNG derived from `seed`). */
  rng?: Rng;
  /** Custom renderer (defaults to the canvas renderer). */
  render?: (state: GameState) => void;
  /** Called whenever the score changes. */
  onScore?: (score: number, state: GameState) => void;
  /** Canvas width/height in CSS pixels. */
  width?: number;
  height?: number;
  /** Disable the WebAudio click track. */
  mute?: boolean;
  /** Disable keyboard capture (headless mode). */
  headless?: boolean;
}

/** The plugin handle returned by `createSiege`. */
export interface SiegeHandle {
  /** Current game state snapshot. */
  state(): GameState;
  /** Feeds one keystroke. */
  type(char: string): GameState;
  /** Submits the current target. */
  submit(): GameState;
  /** Advances the simulation by `dt` seconds. */
  tick(dt: number): GameState;
  /** Pauses / resumes / resets. */
  pause(): GameState;
  resume(): GameState;
  reset(): GameState;
  /** Tears down listeners, audio and rAF. */
  destroy(): void;
  /** The underlying game handle (escape hatch for advanced plugins). */
  game: Game;
  /** The corpus in use. */
  corpus: Corpus;
  /** The RNG in use. */
  rng: Rng;
}

/**
 * Creates a Siege instance.
 *
 * When `mount` is provided, a canvas + HUD is rendered into it and keyboard
 * input is captured. When `headless` is true (or `mount` is omitted), the
 * core runs without any DOM — useful for scoring bots and tests.
 */
export function createSiege(options: SiegeOptions = {}): SiegeHandle {
  const corpus: Corpus = options.loadedCorpus ?? (options.corpus ? loadCorpus(options.corpus) : DEFAULT_CORPUS);
  const rng = options.rng ?? createRng(String(options.seed ?? 'siege'));
  const game = createGame({ ...options, corpus });

  let renderer: Renderer | null = null;
  let input: InputHandle | null = null;
  let audio: AudioHandle | null = null;
  let announcer: Announcer | null = null;
  let raf = 0;
  let lastTime = 0;
  let lastScore = 0;
  let lastStatus = game.state().status;
  let destroyed = false;

  const headless = options.headless === true || !options.mount;

  if (!headless && options.mount) {
    const root = options.mount;
    root.innerHTML = '';
    root.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:8px;padding:16px;font-family:monospace;color:#e6edf3;background:#0d1117;';

    const canvas = document.createElement('canvas');
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', 'StackTraceSiege game board');
    root.appendChild(canvas);

    const hint = document.createElement('p');
    hint.textContent = 'Type the frame text · Enter to submit · Space/P pause · R reset · M mute';
    hint.style.cssText = 'font-size:12px;color:#8b949e;margin:0;';
    root.appendChild(hint);

    announcer = createAnnouncer(root);
    const reducedMotion = isReducedMotion();
    renderer = createRenderer({ canvas, width: options.width ?? 960, height: options.height ?? 640, reducedMotion });
    audio = createAudio();
    if (options.mute) audio.setMuted(true);

    input = createInput({
      onType: (char) => {
        game.type(char);
        afterAction();
      },
      onSubmit: () => {
        game.submit();
        afterAction();
      },
      onPause: () => {
        game.pause();
        afterAction();
      },
      onReset: () => {
        game.reset();
        afterAction();
      },
      onMute: () => {
        audio?.toggleMute();
      },
    });

    lastTime = performance.now();
    const loop = (now: number): void => {
      if (destroyed) return;
      const dt = Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;
      if (game.state().status === 'playing') game.tick(dt);
      afterAction();
      if (typeof requestAnimationFrame === 'function') raf = requestAnimationFrame(loop);
    };
    if (typeof requestAnimationFrame === 'function') raf = requestAnimationFrame(loop);
  }

  function afterAction(): void {
    const state = game.state();
    if (renderer) renderer.draw(state);
    else if (options.render) options.render(state);
    if (state.score !== lastScore) {
      lastScore = state.score;
      options.onScore?.(state.score, state);
    }
    if (state.status !== lastStatus) {
      announcer?.announce(statusAnnouncement(state.status));
      lastStatus = state.status;
    }
  }

  return {
    state: () => game.state(),
    type: (char) => {
      const s = game.type(char);
      afterAction();
      return s;
    },
    submit: () => {
      const s = game.submit();
      afterAction();
      return s;
    },
    tick: (dt) => {
      const s = game.tick(dt);
      afterAction();
      return s;
    },
    pause: () => {
      const s = game.pause();
      afterAction();
      return s;
    },
    resume: () => {
      const s = game.resume();
      afterAction();
      return s;
    },
    reset: () => {
      const s = game.reset();
      afterAction();
      return s;
    },
    destroy: () => {
      if (destroyed) return;
      destroyed = true;
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf);
      input?.destroy();
      audio?.destroy();
      announcer?.destroy();
      renderer?.destroy();
    },
    game,
    corpus,
    rng,
  };
}

export { DEFAULT_CORPUS };
