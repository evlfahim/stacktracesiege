/**
 * Example adapter: feeds a custom corpus (e.g. live Sentry issues) into
 * the plugin surface.
 *
 * Run with:  npx vite-node examples/custom-corpus.ts
 *
 * The adapter loads raw trace strings, hands them to `createSiege`, and
 * prints the first state snapshot plus a few keystrokes so you can see the
 * core working without the bundled corpus.
 */

import { createSiege } from '../src/plugin/index';

const CUSTOM_CORPUS = [
  {
    source: 'custom' as const,
    raw: [
      'RangeError: Maximum call stack size exceeded',
      '    at recurse (/app/src/recurse.js:7:11)',
      '    at recurse (/app/src/recurse.js:7:11)',
      '    at main (/app/src/main.js:3:5)',
    ].join('\n'),
  },
  {
    source: 'custom' as const,
    raw: [
      'TypeError: Cannot read properties of undefined (reading "length")',
      '    at count (/app/src/count.js:12:9)',
      '    at main (/app/src/main.js:4:5)',
    ].join('\n'),
  },
];

const siege = createSiege({
  seed: 'custom-corpus-demo',
  corpus: CUSTOM_CORPUS,
  headless: true,
  onScore: (score) => console.log(`score: ${score}`),
});

console.log('corpus entries:', siege.corpus.entries.length);
console.log('error classes:', siege.corpus.errorClasses.join(', '));
console.log('initial state:', {
  seed: siege.state().seed,
  status: siege.state().status,
  wave: siege.state().wave,
  enemies: siege.state().enemies.length,
});

// Simulate a few keystrokes against the current target.
siege.tick(0);
const target = siege.state().targetText ?? '';
for (const ch of target.slice(0, 5)) siege.type(ch);
console.log('typed so far:', siege.state().typed);
console.log('score after keystrokes:', siege.state().score);

siege.destroy();
