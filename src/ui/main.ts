/**
 * UI entry point: mounts the game into `#app`.
 *
 * Wires the pure reducer (src/core) to the canvas renderer, keyboard
 * input capture and WebAudio feedback. No game logic lives here.
 */

import { createGame, type GameState } from '../core/reducer';
import { createAudio } from './audio';
import { createInput } from './input';
import { createRenderer } from './renderer';
import { createAnnouncer, isReducedMotion, statusAnnouncement } from './a11y';

const WIDTH = 960;
const HEIGHT = 640;

function mount(): void {
  const root = document.getElementById('app');
  if (!root) return;

  root.innerHTML = '';
  root.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:8px;padding:16px;font-family:monospace;color:#e6edf3;background:#0d1117;min-height:100vh;';

  const title = document.createElement('h1');
  title.textContent = 'StackTraceSiege';
  title.style.cssText = 'font-size:20px;margin:0;letter-spacing:2px;';
  root.appendChild(title);

  const canvas = document.createElement('canvas');
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'StackTraceSiege game board');
  root.appendChild(canvas);

  const hint = document.createElement('p');
  hint.textContent = 'Type the frame text · Enter to submit · Space/P pause · R reset · M mute';
  hint.style.cssText = 'font-size:12px;color:#8b949e;margin:0;';
  root.appendChild(hint);

  const announcer = createAnnouncer(root);
  const reducedMotion = isReducedMotion();

  const game = createGame({ seed: new URLSearchParams(window.location.search).get('seed') ?? 'siege' });
  const renderer = createRenderer({ canvas, width: WIDTH, height: HEIGHT, reducedMotion });
  const audio = createAudio();

  let lastState: GameState = game.state();
  let lastKills = 0;
  let lastBreaches = 0;
  let lastBursts = 0;
  let lastStatus = lastState.status;

  function render(): void {
    lastState = game.state();
    renderer.draw(lastState);
    if (lastState.kills > lastKills) audio.blip('kill');
    if (lastState.breaches > lastBreaches) audio.blip('breach');
    if (lastState.focus.bursts > lastBursts) audio.blip('burst');
    lastKills = lastState.kills;
    lastBreaches = lastState.breaches;
    lastBursts = lastState.focus.bursts;
    if (lastState.status !== lastStatus) {
      announcer.announce(statusAnnouncement(lastState.status));
      lastStatus = lastState.status;
    }
  }

  const input = createInput({
    onType: (char) => {
      const before = game.state();
      const after = game.type(char);
      audio.blip(after.errors > before.errors ? 'error' : 'key');
      render();
    },
    onSubmit: () => {
      game.submit();
      render();
    },
    onPause: () => {
      game.pause();
      render();
    },
    onReset: () => {
      game.reset();
      render();
    },
    onMute: () => {
      audio.toggleMute();
    },
  });

  let raf = 0;
  let lastTime = performance.now();
  function loop(now: number): void {
    const dt = Math.min(0.1, (now - lastTime) / 1000);
    lastTime = now;
    if (game.state().status === 'playing') {
      game.tick(dt);
    }
    render();
    raf = requestAnimationFrame(loop);
  }
  raf = requestAnimationFrame(loop);

  // Expose for debugging / tests.
  (window as unknown as { __siege?: unknown }).__siege = { game, renderer, input, audio, announcer, destroy: () => { cancelAnimationFrame(raf); input.destroy(); audio.destroy(); announcer.destroy(); } };
}

mount();
