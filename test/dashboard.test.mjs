/**
 * Dashboard rules, applied from the dashboard-design skill
 * (abdiraimov-otabek/dashboard-design-skill).
 *
 * Each test names the rule it enforces, in the skill's words.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const css = readFileSync(resolve(ROOT, 'public/theme.css'), 'utf8');
const app = readFileSync(resolve(ROOT, 'public/app.js'), 'utf8');
const idx = readFileSync(resolve(ROOT, 'public/index.html'), 'utf8');

test('QUIET: healthy headline figures are ink, not coloured', () => {
  // "Grey and one entity hue for healthy data; bright or warm colour only on
  // what needs attention." All four KPIs were coloured, so none was salient.
  const rule = css.slice(css.indexOf('/* ── QUIET'), css.indexOf('/* ── CONTEXT'));
  for (const sel of ['.stat-card.income  .val', '.stat-card.expense .val', '.stat-card.balance .val']) {
    assert.ok(rule.includes(sel), `${sel} must be neutralised`);
  }
  assert.match(rule, /color:\s*var\(--text-1\)/);
});

test('QUIET: pending keeps a warm hue — unsettled money needs action', () => {
  const rule = css.slice(css.indexOf('/* ── QUIET'), css.indexOf('/* ── CONTEXT'));
  assert.match(rule, /\.stat-card\.pending \.val \{ color: var\(--orange-text\);? \}/);
});

test('CONTEXT: headline numbers carry a baseline', () => {
  // "Every headline number answers 'compared to what?' with one baseline."
  assert.ok(idx.includes('id="sIncomeDelta"'), 'income tile has no delta slot');
  assert.ok(idx.includes('id="sExpenseDelta"'), 'expense tile has no delta slot');
  assert.match(app, /vs last month/);
});

test('CONTEXT: the baseline is the same ELAPSED time, not the whole month', () => {
  // Skill trap: "a partial period compared with a full one as a red delta".
  assert.match(app, /d\.getDate\(\)\s*<=\s*dayOfMonth/);
});

test('DELTAS: lower-is-better metrics flip, and never rely on colour alone', () => {
  // "Deltas are coloured by meaning" + "Red and green never carry meaning alone."
  assert.match(app, /lowerIsBetter \? !up : up/);
  assert.match(app, /'▲'|▲/);
  assert.match(app, /'▼'|▼/);
});

test('HONEST: a missing baseline says so instead of inventing a delta', () => {
  // "— for no data, never a fake $0 or 0%."
  assert.match(app, /no last month/);
});

test('WORDLESS: the sentence under Pending Amounts is gone', () => {
  // "Zero sentences outside tooltips and empty states."
  assert.ok(!/hint\.textContent\s*=\s*'Tap the circle/.test(app),
    'the explanatory sentence must live in a tooltip, not under the heading');
  assert.match(idx, /title="Tap the circle[^"]*"/, 'the explanation should survive as a tooltip');
});

test('GOAL BESIDE THE NUMBER: budgets show what is left', () => {
  // "A target metric shows value, goal and what is left on one tile."
  assert.match(app, /left'/);
  assert.match(app, /over by/);
  assert.ok(css.includes('.tsc-left'), 'no style for the remainder line');
});

test('ATTENTION ON THE DATA: over-budget is flagged on the row, not by colour alone', () => {
  // "The problem is flagged where it appears" + colour rule 8.
  assert.match(css, /content:\s*'OVER'/);
  // The fill is written inline from the category colour, so the override must win.
  assert.match(css, /\.tsc-row:has\(\.tsc-budget\.over\) \.tsc-bar-fill \{ background: var\(--red\) !important/);
});

test('NON-DATA INK: the budget track is pale, only the fill carries weight', () => {
  assert.match(css, /\.tsc-bar \{ background: var\(--bg-subtle\);? \}/);
});
