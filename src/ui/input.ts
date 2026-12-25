/**
 * Keyboard input capture bound to the reducer (thin UI layer).
 *
 * Keys:
 *   printable chars → `type`
 *   Enter          → `submit`
 *   Space / P      → `pause` toggle
 *   R              → `reset`
 *   M              → mute toggle (handled by the caller via callback)
 *
 * Reduced-motion mode is read from `prefers-reduced-motion` and exposed
 * via `isReducedMotion()` so the renderer can skip animated effects.
 */

export interface InputOptions {
  /** Called for each printable character. */
  onType: (char: string) => void;
  /** Called on Enter. */
  onSubmit: () => void;
  /** Called on Space or P (pause toggle). */
  onPause: () => void;
  /** Called on R (reset). */
  onReset: () => void;
  /** Called on M (mute toggle). */
  onMute?: () => void;
  /** Element to attach the keydown listener to (defaults to window). */
  target?: Window | HTMLElement;
}

export interface InputHandle {
  /** Detaches the listener. */
  destroy(): void;
  /** True when the user prefers reduced motion. */
  isReducedMotion(): boolean;
}

export function createInput(options: InputOptions): InputHandle {
  const target: Window | HTMLElement = options.target ?? window;

  function isReducedMotion(): boolean {
    return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false;
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      options.onSubmit();
      return;
    }
    if (event.key === ' ' || event.key === 'p' || event.key === 'P') {
      event.preventDefault();
      options.onPause();
      return;
    }
    if (event.key === 'r' || event.key === 'R') {
      options.onReset();
      return;
    }
    if (event.key === 'm' || event.key === 'M') {
      options.onMute?.();
      return;
    }
    if (event.key.length === 1) {
      event.preventDefault();
      options.onType(event.key);
    }
  }

  target.addEventListener('keydown', onKeyDown as EventListener);
  return {
    destroy: () => target.removeEventListener('keydown', onKeyDown as EventListener),
    isReducedMotion,
  };
}
