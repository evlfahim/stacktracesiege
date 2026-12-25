/**
 * Accessibility helpers (thin UI layer).
 *
 * - `createAnnouncer` — a visually-hidden `aria-live="polite"` region that
 *   announces status changes (pause/resume/game over/reset) to screen readers.
 * - `isReducedMotion` — reads `prefers-reduced-motion`.
 * - `statusAnnouncement` — maps a game status to a spoken message.
 */

import type { GameStatus } from '../core/reducer';

export interface Announcer {
  /** Announces a message (re-announces even if identical to the previous one). */
  announce(message: string): void;
  /** The underlying live region element. */
  readonly element: HTMLElement;
  /** Removes the region from the DOM. */
  destroy(): void;
}

export function createAnnouncer(container: HTMLElement): Announcer {
  const el = document.createElement('div');
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');
  el.setAttribute('aria-atomic', 'true');
  el.className = 'sr-only';
  el.style.cssText =
    'position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0;';
  container.appendChild(el);

  return {
    element: el,
    announce(message: string): void {
      if (!message) return;
      // Clear then re-set so identical messages are re-announced.
      el.textContent = '';
      // Defer so the DOM observer sees a change.
      setTimeout(() => {
        el.textContent = message;
      }, 0);
    },
    destroy(): void {
      el.remove();
    },
  };
}

/** True when the user prefers reduced motion. */
export function isReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false;
}

/** Spoken message for a status transition. */
export function statusAnnouncement(status: GameStatus): string {
  switch (status) {
    case 'paused':
      return 'Game paused';
    case 'playing':
      return 'Game resumed';
    case 'over':
      return 'Game over';
  }
}
