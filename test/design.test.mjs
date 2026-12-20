/**
 * Design-system and UI-primitive regression tests.
 *
 * These are STATIC checks against the CSS and markup. They cannot tell you a
 * screen looks right — no browser is available here — but they do lock in the
 * structural invariants the audit found broken, so those cannot silently
 * regress. Visual verification is a separate, manual step (UI_UX_AUDIT.md).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const css  = readFileSync(resolve(ROOT, 'public/styles.css'), 'utf8');
const idx  = readFileSync(resolve(ROOT, 'public/index.html'), 'utf8');
const app  = readFileSync(resolve(ROOT, 'public/app.js'), 'utf8');
const setup = readFileSync(resolve(ROOT, 'public/category-setup.js'), 'utf8');

const lightRoot = css.slice(css.indexOf(':root {'), css.indexOf('[data-theme="dark"]'));

// ── Token system ─────────────────────────────────────────────────────────────
test('the type scale is declared as nine steps', () => {
  for (let i = 1; i <= 9; i++) assert.match(lightRoot, new RegExp(`--fs-${i}\\s*:`), `--fs-${i} missing`);
});

test('the spacing scale is declared as ten steps on a 4px rhythm', () => {
  for (let i = 1; i <= 10; i++) assert.match(lightRoot, new RegExp(`--s-${i}\\s*:`), `--s-${i} missing`);
  assert.match(lightRoot, /--s-1:\s*4px/);
  assert.match(lightRoot, /--s-4:\s*16px/);
});

test('semantic role tokens exist in BOTH themes', () => {
  const dark = css.slice(css.indexOf('[data-theme="dark"]'));
  for (const t of ['--scrim', '--card-border', '--sheet-shadow', '--focus-ring', '--bg-hover']) {
    assert.ok(lightRoot.includes(t), `${t} missing from :root`);
    assert.ok(dark.includes(t), `${t} missing from the dark theme`);
  }
});

test('UI-7: the old palette fossils are gone', () => {
  assert.equal((css.match(/rgba\(15,\s*169,\s*116/g) || []).length, 0,
    'rgba(15,169,116) is the LANDING page green; it must not sit beside --green');
  assert.equal((css.match(/#0FA974/gi) || []).length, 0);
});

test('UI-7: tints compose from the same colour as the solid', () => {
  assert.match(lightRoot, /--green-rgb\s*:\s*0 201 122/);
  assert.ok(css.includes('rgb(var(--green-rgb)'), 'tints should reference the shared triple');
});

test('UI-14: no duplicate @keyframes spin', () => {
  assert.equal((css.match(/@keyframes spin\b/g) || []).length, 1);
});

// ── Breakpoints (UI-5 / UI-6) ───────────────────────────────────────────────
test('UI-5: the 600-768 band is explicitly handled', () => {
  assert.ok(/@media \(min-width: 600px\) and \(max-width: 768px\)/.test(css),
    'the band where a desktop modal rendered under the mobile nav must be covered');
});

test('UI-6: the snackbar clears the bottom nav inside that band', () => {
  const band = css.slice(css.indexOf('@media (min-width: 600px) and (max-width: 768px)'));
  assert.ok(band.includes('.undo-snackbar'), 'snackbar offset not corrected for the nav band');
});

// ── Components ───────────────────────────────────────────────────────────────
test('UI-4: .btn-sm no longer defeats .btn-primary', () => {
  assert.ok(css.includes('.btn.btn-primary.btn-sm'),
    'the primary skin must be restored at higher specificity');
});

test('UI-9: sheet shadow is theme-aware', () => {
  assert.ok(css.includes('box-shadow: var(--sheet-shadow)'),
    'sheets must not use a hardcoded black shadow — invisible on a dark page');
});

test('UI-10: category badges do not use the raw category colour as text', () => {
  assert.ok(/\.tx-badge\s*\{[^}]*color:\s*var\(--text-1\)/.test(css),
    'a pastel category rendered near-white on near-white');
});

test('one card elevation strategy covers every card-like surface', () => {
  const rule = css.slice(css.indexOf('.card, .stat-card, .cmp-card'));
  for (const sel of ['.chart-wrap', '.monthly-summary', '.insight-card', '.yearly-wrap']) {
    assert.ok(rule.slice(0, 400).includes(sel), `${sel} not unified`);
  }
});

// ── UX-1: no native dialogs ─────────────────────────────────────────────────
const stripComments = (src) =>
  src.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').filter(l => !/^\s*(\/\/|\*)/.test(l)).join('\n');

test('UX-1: no native alert() survives in app.js', () => {
  const calls = (stripComments(app).match(/\balert\(/g) || []).length;
  assert.equal(calls, 0, 'alert() blocks the thread, cannot be themed, and leaks the hostname on iOS');
});

test('UX-1: no native alert() survives in category-setup.js', () => {
  assert.equal((stripComments(setup).match(/\balert\(/g) || []).length, 0);
});

test('UX-1: form validation uses inline field errors, not toasts', () => {
  // A toast cannot tell the user WHICH field is wrong.
  assert.ok(app.includes("fieldError('txAmount'"), 'amount errors should attach to the amount field');
  assert.ok(app.includes("fieldError('txCategory'"), 'category errors should attach to the category field');
});

// ── UX-2: no false empty states at load ─────────────────────────────────────
test('UX-2: the initial DOM does not assert the user has no data', () => {
  for (const lie of ['No pending amounts', 'No expenses this month']) {
    assert.ok(!idx.includes(`class="empty">${lie}`),
      `"${lie}" shipped as initial markup — it is a false statement during load`);
  }
});

test('UX-2: skeletons replace them and declare aria-busy', () => {
  assert.ok(idx.includes('skel-line'), 'no skeleton markup found');
  assert.ok(idx.includes('aria-busy="true"'), 'loading regions must be announced as busy');
  assert.ok(app.includes('_clearBusy'), 'aria-busy must be cleared when content arrives');
});

// ── Accessibility carried forward from Phase 4 ──────────────────────────────
test('focus ring, reduced motion and overlay hiding are all still present', () => {
  assert.ok(css.includes(':focus-visible'));
  assert.ok(css.includes('prefers-reduced-motion'));
  assert.ok(css.includes('visibility: hidden'));
});

test('control boundaries meet the 3:1 UI-component threshold', () => {
  assert.ok(lightRoot.includes('--border-interactive'),
    '--border at 1.07:1 was the only focus signal on inputs');
  assert.ok(/input, select, textarea \{ border-color: var\(--border-interactive\)/.test(css));
});
