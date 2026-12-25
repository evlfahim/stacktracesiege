/**
 * Headless performance benchmark for StackTraceSiege.
 *
 * Asserts that a full frame (reducer tick + typing + canvas draw) stays
 * under the 60fps budget (16.67ms) with 40 live enemies.
 *
 * Run with: npm run bench
 */
import { createGame } from '../src/core/reducer';
import { createRenderer } from '../src/ui/renderer';

const TARGET_ENEMIES = 40;
const FRAMES = 600;
const FRAME_BUDGET_MS = 1000 / 60;

/** Minimal 2D context stub — records nothing, just satisfies the renderer. */
function makeCtxStub() {
  const noop = () => undefined;
  return {
    fillStyle: '', strokeStyle: '', lineWidth: 0, font: '', textBaseline: '',
    textAlign: '', globalAlpha: 1, shadowColor: '', shadowBlur: 0,
    setTransform: noop, fillRect: noop, strokeRect: noop, beginPath: noop,
    moveTo: noop, lineTo: noop, stroke: noop, fill: noop, roundRect: noop,
    fillText: noop, save: noop, restore: noop,
  } as unknown as CanvasRenderingContext2D;
}

function makeCanvasStub(width: number, height: number) {
  return {
    width: 0, height: 0,
    style: {} as Record<string, string>,
    getContext: () => makeCtxStub(),
  } as unknown as HTMLCanvasElement;
}

function main(): void {
  const game = createGame({ seed: 'bench', spawnInterval: 0.05, bugRatio: 0, lives: 1000, maxHp: 1000 });

  // Fill the field to the cap.
  let guard = 0;
  while (game.state().enemies.length < TARGET_ENEMIES && guard++ < 5000) {
    game.tick(0.05);
  }
  const live = game.state().enemies.length;
  if (live < TARGET_ENEMIES) {
    console.error(`FAIL: only ${live} enemies live (expected ${TARGET_ENEMIES})`);
    process.exit(1);
  }

  const canvas = makeCanvasStub(960, 640);
  const renderer = createRenderer({ canvas, width: 960, height: 640, reducedMotion: true });

  const frameTimes: number[] = [];
  for (let i = 0; i < FRAMES; i++) {
    const t0 = performance.now();
    game.tick(1 / 60);
    // Simulate a keystroke every few frames against the current target.
    if (i % 6 === 0) {
      const text = game.state().targetText;
      if (text) game.type(text[game.state().typed.length] ?? 'a');
    }
    renderer.draw(game.state());
    frameTimes.push(performance.now() - t0);
  }

  frameTimes.sort((a, b) => a - b);
  const mean = frameTimes.reduce((s, t) => s + t, 0) / frameTimes.length;
  const p50 = frameTimes[Math.floor(frameTimes.length * 0.5)];
  const p95 = frameTimes[Math.floor(frameTimes.length * 0.95)];
  const max = frameTimes[frameTimes.length - 1];

  console.log(`Enemies live: ${live}`);
  console.log(`Frames measured: ${FRAMES}`);
  console.log(`Mean: ${mean.toFixed(3)}ms  p50: ${p50.toFixed(3)}ms  p95: ${p95.toFixed(3)}ms  max: ${max.toFixed(3)}ms`);
  console.log(`Budget: ${FRAME_BUDGET_MS.toFixed(2)}ms (60fps)`);

  if (mean > FRAME_BUDGET_MS || p95 > FRAME_BUDGET_MS) {
    console.error('FAIL: frame budget exceeded');
    process.exit(1);
  }
  console.log('PASS: 60fps budget met with 40 live enemies');
}

main();
