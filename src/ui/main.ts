/**
 * UI entry point: mounts the game into `#app`.
 *
 * The canvas renderer, input capture and HUD live here in `src/ui/`.
 * Filled in by step 9 of SENTRY-PLAN.md.
 */

import { gameName } from '../core/index';

function mount(): void {
  const root = document.getElementById('app');
  if (!root) return;
  root.textContent = `${gameName()} — scaffold ready.`;
}

mount();