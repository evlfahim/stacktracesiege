import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createRenderer } from '../src/ui/renderer';
import { createInput } from '../src/ui/input';
import { createAudio } from '../src/ui/audio';
import { createGame } from '../src/core/reducer';

describe('UI mount (happy-dom)', () => {
  let canvas: HTMLCanvasElement;

  beforeEach(() => {
    document.body.innerHTML = '<div id="app"></div>';
    canvas = document.createElement('canvas');
    document.body.appendChild(canvas);
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('renderer draws without throwing and resizes', () => {
    const renderer = createRenderer({ canvas, width: 960, height: 640 });
    const game = createGame({ seed: 'mount-test' });
    game.tick(0);
    expect(() => renderer.draw(game.state())).not.toThrow();
    renderer.resize();
    expect(canvas.width).toBeGreaterThan(0);
  });

  it('input captures keys and routes to callbacks', () => {
    const typed: string[] = [];
    let submitted = 0;
    let paused = 0;
    let reset = 0;
    const input = createInput({
      onType: (c) => typed.push(c),
      onSubmit: () => submitted++,
      onPause: () => paused++,
      onReset: () => reset++,
      target: window,
    });
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ' }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r' }));
    expect(typed).toEqual(['a']);
    expect(submitted).toBe(1);
    expect(paused).toBe(1);
    expect(reset).toBe(1);
    input.destroy();
  });

  it('audio mute toggles', () => {
    const audio = createAudio();
    expect(audio.isMuted()).toBe(false);
    audio.toggleMute();
    expect(audio.isMuted()).toBe(true);
    audio.destroy();
  });

  it('reducer + renderer round-trip: typing advances state', () => {
    const game = createGame({ seed: 'mount-test' });
    const renderer = createRenderer({ canvas, width: 960, height: 640 });
    game.tick(0);
    const s0 = game.state();
    const target = s0.targetText ?? '';
    expect(target.length).toBeGreaterThan(0);
    for (const ch of target) game.type(ch);
    const s1 = game.state();
    expect(s1.typed.length).toBeGreaterThan(0);
    expect(() => renderer.draw(s1)).not.toThrow();
  });
});
