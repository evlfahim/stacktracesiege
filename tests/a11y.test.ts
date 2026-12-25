import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createAnnouncer, isReducedMotion, statusAnnouncement } from '../src/ui/a11y';
import { createRenderer } from '../src/ui/renderer';
import { createGame } from '../src/core/reducer';

describe('a11y', () => {
  beforeEach(() => { document.body.innerHTML = '<div id="app"></div>'; });
  afterEach(() => { document.body.innerHTML = ''; vi.restoreAllMocks(); });

  it('announcer creates a polite live region and announces', async () => {
    const root = document.getElementById('app')!;
    const ann = createAnnouncer(root);
    expect(ann.element.getAttribute('aria-live')).toBe('polite');
    expect(ann.element.getAttribute('role')).toBe('status');
    ann.announce('Game paused');
    await new Promise((r) => setTimeout(r, 5));
    expect(ann.element.textContent).toBe('Game paused');
    ann.destroy();
    expect(root.contains(ann.element)).toBe(false);
  });

  it('statusAnnouncement maps statuses', () => {
    expect(statusAnnouncement('paused')).toBe('Game paused');
    expect(statusAnnouncement('playing')).toBe('Game resumed');
    expect(statusAnnouncement('over')).toBe('Game over');
  });

  it('isReducedMotion reads matchMedia', () => {
    const orig = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: q.includes('reduce'), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as typeof window.matchMedia;
    expect(isReducedMotion()).toBe(true);
    window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as typeof window.matchMedia;
    expect(isReducedMotion()).toBe(false);
    window.matchMedia = orig;
  });

  it('renderer draws with reducedMotion without throwing', () => {
    const canvas = document.createElement('canvas');
    document.body.appendChild(canvas);
    const renderer = createRenderer({ canvas, width: 960, height: 640, reducedMotion: true });
    const game = createGame({ seed: 'a11y' });
    game.tick(0);
    expect(() => renderer.draw(game.state())).not.toThrow();
  });

  it('pause announces via status transition', () => {
    const game = createGame({ seed: 'a11y' });
    expect(game.state().status).toBe('playing');
    game.pause();
    expect(game.state().status).toBe('paused');
    expect(statusAnnouncement(game.state().status)).toBe('Game paused');
    game.resume();
    expect(game.state().status).toBe('playing');
  });
});
