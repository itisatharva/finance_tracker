/**
 * Visual-system v2 (public/theme.css) regression tests.
 *
 * The contrast test COMPUTES ratios from the declared tokens rather than
 * asserting a hardcoded number. A palette tweak that quietly drops a token
 * below AA therefore fails the build instead of shipping — light --text-3
 * was caught at 4.24:1 this way.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const css = readFileSync(resolve(ROOT, 'public/theme.css'), 'utf8');
const idx = readFileSync(resolve(ROOT, 'public/index.html'), 'utf8');
const sw  = readFileSync(resolve(ROOT, 'public/sw.js'), 'utf8');

const block = (start, end) => css.slice(css.indexOf(start), end ? css.indexOf(end) : undefined);
const tokens = (b) => Object.fromEntries([...b.matchAll(/--([\w-]+):\s*(#[0-9A-Fa-f]{6})/g)].map(m => [m[1], m[2]]));
const LIGHT = tokens(block(':root {', '[data-theme="dark"]'));
const DARK  = tokens(block('[data-theme="dark"] {', '/* ── 2. TYPE'));

const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const lum = (h) => { const n = h.replace('#', ''); const [r, g, b] = [0, 2, 4].map(i => parseInt(n.slice(i, i + 2), 16)); return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b); };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

for (const [name, t] of [['light', LIGHT], ['dark', DARK]]) {
  test(`${name}: every text token clears WCAG AA on every surface`, () => {
    const surfaces = ['bg-card', 'bg-page', 'bg-input', 'bg-subtle'].map(k => t[k]).filter(Boolean);
    assert.ok(surfaces.length === 4, `${name} is missing a surface token`);
    for (const fg of ['text-1', 'text-2', 'text-3', 'green-text', 'red-text', 'orange-text']) {
      assert.ok(t[fg], `${name} is missing --${fg}`);
      const worst = Math.min(...surfaces.map(s => ratio(t[fg], s)));
      assert.ok(worst >= 4.5, `${name} --${fg} (${t[fg]}) is ${worst.toFixed(2)}:1 — below AA`);
    }
  });
}

test('money keeps distinct fill and text variants', () => {
  // The fill colours stay vivid for bars and sparklines; the -text variants
  // carry the contrast. Collapsing them re-creates the 1.99:1 income figure.
  for (const t of [LIGHT, DARK]) {
    for (const hue of ['green', 'red', 'orange']) {
      assert.ok(t[hue] && t[`${hue}-text`], `missing --${hue} or --${hue}-text`);
      assert.notEqual(t[hue], t[`${hue}-text`], `--${hue} and --${hue}-text must differ`);
    }
  }
});

test('figures use tabular numerals', () => {
  // Proportional digits make every amount in a column shift width as values
  // change — the most visible typographic failure in a ledger.
  assert.match(css, /font-variant-numeric:\s*tabular-nums/);
  for (const sel of ['.val', '.tx-amount', '.p-amount']) {
    assert.ok(css.includes(sel), `${sel} missing from the tabular-nums rule`);
  }
});

test('surfaces use hairline structure, not stacked shadows', () => {
  const surfaces = block('/* ── 3. SURFACES', '/* ── 4.');
  assert.match(surfaces, /box-shadow:\s*none/);
  assert.match(surfaces, /border:\s*1px solid var\(--card-border\)/);
});

test('mobile shows a 2-up stat grid with no orphan card', () => {
  const m = block('/* ── 13. MOBILE DENSITY');
  assert.match(m, /grid-template-columns:\s*repeat\(2/);
  // Four cards in a 2-up grid strand the third unless two of them span.
  assert.match(m, /\.stat-card\.balance,\s*\.stat-card\.pending\s*\{\s*grid-column:\s*1 \/ -1/);
});

test('theme.css is linked after styles.css and is precached', () => {
  const sIdx = idx.indexOf('styles.css');
  const tIdx = idx.indexOf('theme.css');
  assert.ok(tIdx > -1, 'theme.css is not linked');
  assert.ok(tIdx > sIdx, 'theme.css must load after styles.css to win on source order');
  assert.ok(sw.includes("'/theme.css'"), 'theme.css missing from the service worker precache');
});

test('PWA safe areas and touch sizing are honoured', () => {
  assert.match(css, /env\(safe-area-inset-bottom/);
  assert.match(css, /@media \(display-mode: standalone\)/);
  assert.match(css, /@media \(pointer: coarse\)[\s\S]{0,200}font-size:\s*16px/);
  assert.match(css, /min-height:\s*44px/);
});

test('reduced motion is still honoured by the new layer', () => {
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
});
