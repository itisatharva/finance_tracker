/**
 * Regression tests for public/safe.js — the escaping helpers introduced to fix
 * SEC-1..SEC-5. Each test names the roadmap item it guards.
 *
 * Run: npm test
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

// public/safe.js is a classic browser script that attaches to `window`, so it
// cannot be imported. Evaluate it in a sandboxed vm context with a window shim.
// The script body is a fixed file read from disk — nothing is interpolated into
// it — and the sandbox has no access to this module's scope.
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sandbox = { window: {} };
vm.createContext(sandbox);
vm.runInContext(readFileSync(resolve(ROOT, 'public/safe.js'), 'utf8'), sandbox, {
  filename: 'public/safe.js',
});
const { esc, escAttr, csvCell, safeColor } = sandbox.window;

// ── SEC-1: HTML text escaping ────────────────────────────────────────────────
test('SEC-1: esc() neutralises the script-injection payload', () => {
  assert.equal(
    esc('<img src=x onerror=alert(1)>'),
    '&lt;img src=x onerror=alert(1)&gt;'
  );
});

test('SEC-1: esc() covers all five dangerous characters', () => {
  assert.equal(esc(`&<>"'`), '&amp;&lt;&gt;&quot;&#39;');
});

test('SEC-1: esc() escapes & first, so entities are not double-decoded', () => {
  // If & were escaped last, '<' -> '&lt;' -> '&amp;lt;' would be wrong.
  assert.equal(esc('&lt;'), '&amp;lt;');
});

test('SEC-1: esc() handles null and undefined without throwing', () => {
  assert.equal(esc(null), '');
  assert.equal(esc(undefined), '');
  assert.equal(esc(0), '0');
});

test('escAttr is esc — documented alias, same output', () => {
  assert.equal(escAttr(`" onfocus="alert(1)`), esc(`" onfocus="alert(1)`));
  assert.ok(!escAttr(`" onfocus="alert(1)`).includes('"'));
});

// ── SEC-5: CSV formula injection ─────────────────────────────────────────────
test('SEC-5: csvCell() neutralises a leading = (formula injection)', () => {
  const out = csvCell('=HYPERLINK("https://evil.tld","Total")');
  assert.ok(out.startsWith(`"'=`), `expected leading apostrophe, got ${out}`);
});

test('SEC-5: csvCell() neutralises every formula-trigger character', () => {
  for (const ch of ['=', '+', '-', '@', '\t', '\r']) {
    assert.ok(csvCell(ch + 'cmd').startsWith(`"'`), `not neutralised: ${JSON.stringify(ch)}`);
  }
});

test('SEC-5: csvCell() quotes commas so columns cannot break', () => {
  assert.equal(csvCell('Food, Dining'), '"Food, Dining"');
});

test('SEC-5: csvCell() doubles inner quotes', () => {
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
});

test('SEC-5: csvCell() leaves ordinary values alone apart from quoting', () => {
  assert.equal(csvCell('Groceries'), '"Groceries"');
  assert.equal(csvCell(1234.5), '"1234.5"');
  assert.equal(csvCell(null), '""');
});

test('SEC-5: a negative amount is still neutralised but value preserved', () => {
  // -500 starts with '-', a formula trigger. Value must survive round-trip.
  const out = csvCell(-500);
  assert.equal(out, `"'-500"`);
});

// ── XSS-7: colour values rendered into style="" ──────────────────────────────
test('XSS-7: safeColor() passes a valid 6-digit hex', () => {
  assert.equal(safeColor('#E84545'), '#E84545');
  assert.equal(safeColor('#00c97a'), '#00c97a');
});

test('XSS-7: safeColor() rejects an attribute-breaking payload', () => {
  assert.equal(safeColor('red" onload="alert(1)'), '#6b7280');
});

test('XSS-7: safeColor() rejects shorthand, names and empty values', () => {
  for (const bad of ['#fff', 'red', '', null, undefined, 'rgb(0,0,0)']) {
    assert.equal(safeColor(bad), '#6b7280', `should reject ${JSON.stringify(bad)}`);
  }
});

test('XSS-7: safeColor() honours a caller-supplied fallback', () => {
  assert.equal(safeColor('nope', '#123456'), '#123456');
});
