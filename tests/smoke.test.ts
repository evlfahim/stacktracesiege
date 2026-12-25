/**
 * Smoke test: verifies the toolchain end-to-end —
 * TypeScript compilation, Vitest, happy-dom environment, and the
 * src/core + src/ui module layout.
 */

import { describe, it, expect } from 'vitest';
import { gameName } from '../src/core/index';

describe('scaffold smoke test', () => {
  it('loads the core module', () => {
    expect(gameName()).toBe('StackTraceSiege');
  });

  it('runs in a happy-dom environment', () => {
    document.body.innerHTML = '<div id="app"></div>';
    const root = document.getElementById('app');
    expect(root).not.toBeNull();
    root!.textContent = 'mounted';
    expect(document.getElementById('app')?.textContent).toBe('mounted');
  });

  it('can import the ui entry module', async () => {
    // Importing ui/main.ts executes mount(); it must not throw.
    await import('../src/ui/main');
    expect(document.getElementById('app')?.textContent).toContain('StackTraceSiege');
  });
});