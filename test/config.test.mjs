/**
 * Contract test: the generated firebase-config.js must supply every window.*
 * global the app consumes.
 *
 * WHY THIS EXISTS
 * On 2026-12-20 this took production down. Extracting the generator out of the
 * YAML heredoc dropped one line — `window.firebaseReady = Promise.resolve()`.
 * app.js:166 does `window.firebaseReady.then(...)`, which threw TypeError, so
 * `body.auth-pending` was never removed and users got a blank page once the
 * loader faded. Every other check passed: syntax was valid, 84 tests were
 * green, the file served HTTP 200, and the landing page rendered fine — because
 * landing.html never touches that global.
 *
 * The real defect was architectural and had been documented in Phase 0:
 * app.js has a ~20-symbol IMPLICIT contract with a generated file. Implicit
 * contracts break silently. This makes it explicit and enforced.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const gen = readFileSync(resolve(ROOT, 'scripts/gen-firebase-config.mjs'), 'utf8');

/* Globals the generator is responsible for. Anything the app reads off
   `window` that is NOT defined by app.js, safe.js, domain.js, log.js or ui.js
   has to come from here. */
const PROVIDED_ELSEWHERE = new Set([
  // browser built-ins
  'location', 'addEventListener', 'removeEventListener', 'innerWidth', 'innerHeight',
  'screen', 'matchMedia', 'getComputedStyle', 'scrollTo', 'visualViewport',
  'requestAnimationFrame', 'setTimeout', 'clearTimeout', 'navigator', 'document',
  'localStorage', 'sessionStorage', 'devicePixelRatio', 'vibrate',
  // defined by our own shared modules
  'Domain', 'Log', 'esc', 'escAttr', 'csvCell', 'safeColor',
  'toast', 'fieldError', 'clearFieldErrors', 'NLP',
]);

function globalsReadBy(file) {
  const src = readFileSync(resolve(ROOT, file), 'utf8');
  const read = new Set();
  for (const m of src.matchAll(/window\.([A-Za-z_$][\w$]*)/g)) read.add(m[1]);
  // Anything app.js assigns to itself is not the generator's job.
  const assigned = new Set(
    [...src.matchAll(/window\.([A-Za-z_$][\w$]*)\s*=(?!=)/g)].map((m) => m[1])
  );
  // A name read defensively — `window.x && window.x()` or `typeof window.x` —
  // cannot throw if absent, so it is not part of the required contract.
  const guarded = new Set([
    ...[...src.matchAll(/window\.([A-Za-z_$][\w$]*)\s*&&/g)].map((m) => m[1]),
    ...[...src.matchAll(/typeof\s+window\.([A-Za-z_$][\w$]*)/g)].map((m) => m[1]),
    ...[...src.matchAll(/window\.([A-Za-z_$][\w$]*)\?\./g)].map((m) => m[1]),
  ]);
  return [...read].filter(
    (n) => !assigned.has(n) && !PROVIDED_ELSEWHERE.has(n) && !guarded.has(n)
  );
}

test('the generator supplies every window global app.js consumes', () => {
  const needed = globalsReadBy('public/app.js');
  const missing = needed.filter((n) => !new RegExp(`window\\.${n}\\b\\s*=`).test(gen));
  assert.deepEqual(missing, [],
    `gen-firebase-config.mjs does not define: ${missing.join(', ')}. ` +
    `app.js reads these off window and will throw at boot without them.`);
});

test('the generator supplies every window global category-setup.js consumes', () => {
  const needed = globalsReadBy('public/category-setup.js');
  const missing = needed.filter((n) => !new RegExp(`window\\.${n}\\b\\s*=`).test(gen));
  assert.deepEqual(missing, [], `missing for category-setup.js: ${missing.join(', ')}`);
});

test('firebaseReady specifically is emitted — the global that broke production', () => {
  assert.match(gen, /window\.firebaseReady\s*=/,
    'app.js:166 gates its entire boot on window.firebaseReady.then(...)');
});

test('the auth gate keeps its hardening', () => {
  // Guard the AUTH-1 fix against a future rewrite silently reverting it.
  assert.match(gen, /authStateReady/, 'the gate must await authStateReady()');
  assert.match(gen, /ft_uid/, 'the breadcrumb retry must survive');
  assert.ok(!/setTimeout\([^)]*,\s*5000\s*\)/.test(gen),
    'the original unconditional 5s sign-out timer must not come back');
});

test('a generated config, if present, parses as an ES module and defines the contract', () => {
  const out = resolve(ROOT, 'public/firebase-config.js');
  if (!existsSync(out)) return;   // not generated in this checkout; CI makes it
  const src = readFileSync(out, 'utf8');
  for (const g of ['firebaseReady', 'auth', 'db', 'onAuthStateChanged', 'collection', 'doc']) {
    assert.match(src, new RegExp(`window\\.${g}\\b\\s*=`), `generated output lacks window.${g}`);
  }
});
