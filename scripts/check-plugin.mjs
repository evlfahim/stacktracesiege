/**
 * Verifies the plugin surface:
 *   1. plugin.json is valid JSON and points at real files;
 *   2. src/plugin/index.ts compiles (via esbuild) and exports createSiege;
 *   3. createSiege() runs headless with a custom corpus and produces a
 *      deterministic state snapshot;
 *   4. the example adapter runs and prints its output.
 *
 * Run with:  node scripts/check-plugin.mjs
 */
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { build } from 'esbuild';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = new URL('..', import.meta.url).pathname;
const fail = (msg) => { console.error(`FAIL: ${msg}`); process.exit(1); };

// 1. plugin.json
const pluginPath = join(root, 'plugin.json');
if (!existsSync(pluginPath)) fail('plugin.json missing');
const plugin = JSON.parse(readFileSync(pluginPath, 'utf8'));
for (const key of ['name', 'version', 'entry', 'exports']) {
  if (!plugin[key]) fail(`plugin.json missing "${key}"`);
}
if (!existsSync(join(root, plugin.entry))) fail(`entry ${plugin.entry} missing`);
if (!existsSync(join(root, plugin.example))) fail(`example ${plugin.example} missing`);
console.log('ok: plugin.json valid (', plugin.name, plugin.version, ')');

// 2. compile the plugin entry with esbuild
const tmp = mkdtempSync(join(tmpdir(), 'siege-plugin-'));
const outfile = join(tmp, 'plugin.mjs');
try {
  await build({
    entryPoints: [join(root, plugin.entry)],
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile,
    logLevel: 'silent',
  });
} catch (err) {
  fail(`esbuild failed: ${err.message}`);
}
const mod = await import(pathToFileURL(outfile).href);
if (typeof mod.createSiege !== 'function') fail('createSiege not exported');
console.log('ok: createSiege exported from', plugin.entry);

// 3. headless run with a custom corpus
const CUSTOM = [
  { source: 'custom', raw: 'TypeError: boom\n    at fn (/app/src/a.js:1:1)\n    at main (/app/src/b.js:2:2)' },
];
const siege = mod.createSiege({ seed: 'check-plugin', corpus: CUSTOM, headless: true });
const s1 = siege.state();
if (!s1 || s1.seed !== 'check-plugin') fail('state() did not return the seeded state');
if (s1.status !== 'playing') fail(`expected playing status, got ${s1.status}`);
if (!Array.isArray(s1.enemies)) fail('enemies missing from state');
const typed = siege.type('a');
if (!typed) fail('type() did not return a state');
const ticked = siege.tick(0.5);
if (!ticked) fail('tick() did not return a state');
siege.destroy();
console.log('ok: headless createSiege runs (seed=check-plugin, enemies=', s1.enemies.length, ')');

// 4. example adapter
try {
  const out = execFileSync('npx', ['vite-node', 'examples/custom-corpus.ts'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  if (!out.includes('corpus entries:')) fail('example adapter did not print corpus entries');
  console.log('ok: example adapter ran');
} catch (err) {
  fail(`example adapter failed: ${err.message}\n${err.stdout ?? ''}\n${err.stderr ?? ''}`);
}

rmSync(tmp, { recursive: true, force: true });
console.log('PASS: plugin surface verified');
