/**
 * Round-trip regression tests for the CSV export/import pair.
 *
 * These exist because the SEC-5 fix (quoting + formula-neutralising every
 * exported field) initially BROKE import: parseCSV used a naive
 * line.split(',') and only stripped quotes from the description column, so
 * quoted date and type fields failed validation and every row was silently
 * dropped. Export and import must be tested together, not separately.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// Load the two pure helpers out of their browser files. Both are fixed files
// read from disk; nothing is interpolated into the evaluated source.
function load(file, sandbox) {
  vm.runInContext(readFileSync(resolve(ROOT, file), 'utf8'), sandbox, { filename: file });
}
const sandbox = { window: {}, console };
vm.createContext(sandbox);
load('public/safe.js', sandbox);
const { csvCell } = sandbox.window;

// splitCsvLine lives in app.js, which cannot be evaluated standalone (it
// touches Firebase globals at load). Extract just that function.
const appSrc = readFileSync(resolve(ROOT, 'public/app.js'), 'utf8');
const fnStart = appSrc.indexOf('function splitCsvLine(line) {');
assert.ok(fnStart > -1, 'splitCsvLine not found in app.js');
const fnEnd = appSrc.indexOf('\nfunction parseCSV', fnStart);
vm.runInContext(appSrc.slice(fnStart, fnEnd) + '\nwindow.splitCsvLine = splitCsvLine;', sandbox, {
  filename: 'public/app.js#splitCsvLine',
});
// Spread across the realm boundary: the vm context has its own Array
// constructor, so values returned from it are structurally correct but fail
// assert/strict's prototype check. Copy into a host array first.
const splitCsvLine = (line) => [...sandbox.window.splitCsvLine(line)];

const exportRow = (fields) => fields.map(csvCell).join(',');

// ── Round trip ───────────────────────────────────────────────────────────────
test('round trip: an ordinary row survives export -> import', () => {
  const line = exportRow(['03/15/2026', 'expense', 'Food & Dining', 450, 'Lunch']);
  assert.deepEqual(splitCsvLine(line), ['03/15/2026', 'expense', 'Food & Dining', '450', 'Lunch']);
});

test('round trip: the date column is not left quoted (the regression this guards)', () => {
  const [date] = splitCsvLine(exportRow(['03/15/2026', 'expense', 'X', 1, '']));
  assert.equal(date, '03/15/2026');
  assert.equal(date.split('/').length, 3);
  assert.ok(!Number.isNaN(parseInt(date.split('/')[0], 10)), 'month must parse');
});

test('round trip: the type column matches the income/expense check', () => {
  const [, type] = splitCsvLine(exportRow(['03/15/2026', 'expense', 'X', 1, '']));
  assert.equal(type, 'expense');
});

test('round trip: a formula-injection category survives with its value intact', () => {
  const evil = '=HYPERLINK("https://evil.tld","Total")';
  const line = exportRow(['03/15/2026', 'expense', evil, 10, '']);
  assert.ok(line.includes(`"'=HYPERLINK`), 'must be neutralised on export');
  assert.equal(splitCsvLine(line)[2], evil, 'must round-trip back to the original value');
});

// ── Quoting correctness (IV-4) ───────────────────────────────────────────────
test('a category containing a comma no longer breaks columns', () => {
  const line = exportRow(['03/15/2026', 'expense', 'Food, Dining', 450, 'Lunch']);
  const parts = splitCsvLine(line);
  assert.equal(parts.length, 5);
  assert.equal(parts[2], 'Food, Dining');
});

test('a description containing a comma stays in one field', () => {
  const parts = splitCsvLine(exportRow(['03/15/2026', 'expense', 'X', 1, 'a, b, c']));
  assert.equal(parts.length, 5);
  assert.equal(parts[4], 'a, b, c');
});

test('embedded doubled quotes are decoded', () => {
  const parts = splitCsvLine(exportRow(['03/15/2026', 'expense', 'X', 1, 'say "hi"']));
  assert.equal(parts[4], 'say "hi"');
});

test('unquoted legacy rows still parse (backwards compatibility)', () => {
  // Files exported before the SEC-5 fix, and hand-written CSVs.
  assert.deepEqual(
    splitCsvLine('03/16/2026,income,Salary,85000,March salary'),
    ['03/16/2026', 'income', 'Salary', '85000', 'March salary']
  );
});

test('an empty trailing description yields an empty field, not a missing one', () => {
  const parts = splitCsvLine(exportRow(['03/15/2026', 'expense', 'X', 1, '']));
  assert.equal(parts.length, 5);
  assert.equal(parts[4], '');
});

// ── parseCSV validation (IV-2, DATA-7) ───────────────────────────────────────
// parseCSV lives in app.js and depends on Domain + splitCsvLine, both already
// in the sandbox. Extract just that function the same way.
load('public/domain.js', sandbox);
{
  const start = appSrc.indexOf('function parseCSV(csvText, opts) {');
  assert.ok(start > -1, 'parseCSV not found in app.js');
  const end = appSrc.indexOf('\n}', appSrc.indexOf('return { rows, errors };', start)) + 2;
  vm.runInContext(appSrc.slice(start, end) + '\nwindow.parseCSV = parseCSV;', sandbox, {
    filename: 'public/app.js#parseCSV',
  });
}
const parseCSV = (text, opts) => {
  const r = sandbox.window.parseCSV(text, opts);
  return { rows: [...r.rows], errors: [...r.errors] };
};

const HEADER = 'Date,Type,Category,Amount,Description';
const KNOWN = ['Food & Dining', 'Salary'];

test('parseCSV: a valid row is accepted', () => {
  const { rows, errors } = parseCSV(`${HEADER}\n03/15/2026,expense,Food & Dining,450,Lunch`, { knownCategories: KNOWN });
  assert.equal(errors.length, 0, JSON.stringify(errors));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].amount, 450);
  assert.equal(rows[0].category, 'Food & Dining');
});

test('IV-2: 02/31 is rejected instead of silently rolling to Mar 3', () => {
  const { rows, errors } = parseCSV(`${HEADER}\n02/31/2026,expense,Food & Dining,10,x`, { knownCategories: KNOWN });
  assert.equal(rows.length, 0);
  assert.match(errors[0].reason, /not a real date/);
});

test('IV-2: an unbounded year is rejected', () => {
  const { rows, errors } = parseCSV(`${HEADER}\n12/01/999999,expense,Food & Dining,10,x`, { knownCategories: KNOWN });
  assert.equal(rows.length, 0);
  assert.match(errors[0].reason, /not a real date/);
});

test('DATA-7: a category outside the account is rejected, not silently imported', () => {
  const { rows, errors } = parseCSV(`${HEADER}\n03/15/2026,expense,Nonexistent,10,x`, { knownCategories: KNOWN });
  assert.equal(rows.length, 0);
  assert.match(errors[0].reason, /does not exist in this account/);
});

test('IV-1: a non-numeric amount is rejected with a reason', () => {
  const { rows, errors } = parseCSV(`${HEADER}\n03/15/2026,expense,Food & Dining,abc,x`, { knownCategories: KNOWN });
  assert.equal(rows.length, 0);
  assert.match(errors[0].reason, /Amount/);
});

test('an unknown type is rejected with a reason naming the value', () => {
  const { rows, errors } = parseCSV(`${HEADER}\n03/15/2026,transfer,Food & Dining,10,x`, { knownCategories: KNOWN });
  assert.equal(rows.length, 0);
  assert.match(errors[0].reason, /income.*expense/);
});

test('rejections no longer fail silently — every bad row reports its line', () => {
  const csv = [HEADER,
    '03/15/2026,expense,Food & Dining,450,good',
    '02/31/2026,expense,Food & Dining,10,bad date',
    '03/15/2026,expense,Nope,10,bad category',
  ].join('\n');
  const { rows, errors } = parseCSV(csv, { knownCategories: KNOWN });
  assert.equal(rows.length, 1, 'the one good row imports');
  assert.equal(errors.length, 2, 'both bad rows are reported');
  assert.deepEqual(errors.map(e => e.line), [3, 4], 'line numbers are 1-based and include the header');
});

test('without a known-category list, category existence is not enforced', () => {
  // The preview runs before an account context is guaranteed; it must not
  // reject everything when the category set is unavailable.
  const { rows } = parseCSV(`${HEADER}\n03/15/2026,expense,Anything,10,x`);
  assert.equal(rows.length, 1);
});
