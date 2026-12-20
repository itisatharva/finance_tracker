#!/usr/bin/env node
/**
 * ROADMAP TEST-1. Minimal stand-in for a linter.
 *
 * The project has no build step, no bundler and no type checking, so a syntax
 * error in any public/*.js ships straight to production. This catches that, and
 * additionally guards two defect classes the audit found the hard way:
 *
 *   - FRAG-1: unguarded top-level getElementById().addEventListener(), where
 *     renaming one id in the HTML throws at parse time and the app never boots.
 *   - SEC-1..4: raw interpolation of user data into innerHTML.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PUB  = join(ROOT, 'public');

let failures = 0;
const fail = (m) => { console.error(`  FAIL  ${m}`); failures++; };
const pass = (m) => console.log(`  ok    ${m}`);

// ── 1. Syntax ────────────────────────────────────────────────────────────────
console.log('syntax:');
const jsFiles = readdirSync(PUB).filter(f => f.endsWith('.js'));
for (const f of jsFiles) {
  try {
    execFileSync(process.execPath, ['--check', join(PUB, f)], { stdio: 'pipe' });
    pass(f);
  } catch (e) {
    fail(`${f}: ${String(e.stderr || e).split('\n').find(l => l.includes('Error')) || 'parse error'}`);
  }
}

// ── 2. JSON validity ─────────────────────────────────────────────────────────
console.log('json:');
for (const f of ['public/manifest.json', 'public/model.json', 'firebase.json', '.firebaserc', 'package.json']) {
  try { JSON.parse(readFileSync(join(ROOT, f), 'utf8')); pass(f); }
  catch (e) { fail(`${f}: ${e.message}`); }
}

// ── 3. FRAG-1: unguarded top-level DOM wiring ────────────────────────────────
// Matches `document.getElementById('x').addEventListener(` at column 0 (module
// top level). Inside a function it is conventionally indented, so column-0 is a
// good proxy for "runs at parse time".
console.log('top-level DOM wiring (FRAG-1):');
{
  const src = readFileSync(join(PUB, 'app.js'), 'utf8').split('\n');
  const bad = [];
  src.forEach((line, i) => {
    if (/^document\.getElementById\([^)]*\)\s*\.\s*addEventListener/.test(line)) bad.push(i + 1);
  });
  if (bad.length) fail(`app.js: unguarded top-level listener at line(s) ${bad.join(', ')} — a renamed id throws at parse and the app never boots`);
  else pass('no unguarded top-level getElementById().addEventListener()');
}

// ── 4. SEC-1..4: raw user data into innerHTML ────────────────────────────────
// Flags innerHTML assignments interpolating a known user-controlled expression
// without esc()/escAttr(). Deliberately narrow to stay useful rather than noisy.
console.log('unescaped innerHTML sinks (SEC-1..4):');
{
  const USER_EXPR = /\$\{\s*(?!esc\(|escAttr\(|Number|String|parseFloat|parseInt)([a-zA-Z_$][\w$]*\.)?(category|categoryName|name|description|note|label|cat|desc|acctName|suggestedName)\b[^}]*\}/;
  const bad = [];
  for (const f of ['app.js', 'category-setup.js']) {
    readFileSync(join(PUB, f), 'utf8').split('\n').forEach((line, i) => {
      if (!/innerHTML\s*(\+?=)/.test(line) && !/^\s*`/.test(line)) return;
      // Strip interpolations that already route through a helper, then test.
      const stripped = line.replace(/\$\{[^}]*\b(esc|escAttr|safeColor|csvCell)\s*\([^}]*\}/g, '${SAFE}');
      if (USER_EXPR.test(stripped)) bad.push(`${f}:${i + 1}`);
    });
  }
  if (bad.length) fail(`raw user data in innerHTML at ${bad.join(', ')}`);
  else pass('no raw user-controlled interpolation detected in innerHTML');
}

// ── 5. Frontend accessibility invariants (Phase 4) ──────────────────────────
// These encode regressions this codebase actually shipped. Static checks, so
// they cost nothing to run and cannot drift out of CI.
console.log('accessibility invariants:');
{
  const css = readFileSync(join(PUB, 'styles.css'), 'utf8');
  const idx = readFileSync(join(PUB, 'index.html'), 'utf8');

  const must = [
    [':focus-visible', css, 'A11Y-1: no visible focus indicator — keyboard navigation is invisible'],
    ['prefers-reduced-motion', css, 'A11Y-6: motion is not gated on the user preference'],
    ['visibility: hidden', css, 'A11Y-2: closed overlays would stay in the tab order'],
    ['<main', idx, 'A11Y-7: no main landmark'],
    ['skip-link', idx, 'A11Y-7: no skip link'],
    ['viewport-fit=cover', idx, 'UI-1: env(safe-area-inset-*) is inert without this'],
  ];
  for (const [needle, hay, why] of must) {
    if (hay.includes(needle)) pass(needle);
    else fail(why);
  }

  // Every token referenced must be defined — UI-3 shipped a var(--bg-hover)
  // that was never declared, so the rule silently resolved to `unset`.
  // Only flag var(--x) with NO fallback. var(--x, default) is safe even when
  // the token is set at runtime from JS, as --sidebar-open-w is.
  const used = new Set(
    [...css.matchAll(/var\(\s*(--[\w-]+)\s*([,)])/g)]
      .filter(m => m[2] === ')')
      .map(m => m[1])
  );
  // Not anchored to line start: CSS permits several declarations per line,
  // and the scales are written that way for readability.
  const declared = new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map(m => m[1]));
  const undef = [...used].filter(v => !declared.has(v));
  if (undef.length) fail(`undefined CSS custom propert${undef.length > 1 ? 'ies' : 'y'}: ${undef.join(', ')}`);
  else pass('every var(--token) is declared');

  // §7: a visible control with no handler is worse than no control.
  for (const id of ['txDateFrom', 'txDateTo', 'txClearDates']) {
    const inMarkup = idx.includes(`id="${id}"`);
    const inJs = readFileSync(join(PUB, 'app.js'), 'utf8').includes(`'${id}'`);
    if (inMarkup && !inJs) fail(`§7: #${id} is rendered but has no handler in app.js`);
  }
  pass('no rendered-but-inert date filter controls');
}

// ── 6. Service worker must precache every script index.html loads ──────────
// Phases 2-5 added four classic scripts and none reached SHELL_ASSETS, so a
// cold offline load would have left esc/Domain/Log/toast undefined.
console.log('service worker precache:');
{
  const sw = readFileSync(join(PUB, 'sw.js'), 'utf8');
  const idx = readFileSync(join(PUB, 'index.html'), 'utf8');
  const loaded = [...idx.matchAll(/src="(\/[a-zA-Z0-9_-]+\.js)"/g)].map(m => m[1]);
  const missing = [...new Set(loaded)].filter(f => !sw.includes(`'${f}'`));
  if (missing.length) fail('sw.js does not precache: ' + missing.join(', ') + ' — breaks cold offline load');
  else pass('every script index.html loads is precached');
}

console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exit(failures ? 1 : 0);
