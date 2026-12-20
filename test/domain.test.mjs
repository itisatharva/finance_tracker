/**
 * Business-rule tests for public/domain.js, plus a static consistency check
 * between the client limits and firestore.rules.
 *
 * WHY THE SYNC TEST MATTERS
 * domain.js is a UX affordance; firestore.rules is the actual trust boundary.
 * If they drift, the client either rejects writes the server would accept
 * (merely annoying) or accepts writes the server rejects (a broken feature
 * that only shows up in production). This test fails the build on drift.
 *
 * LIMITATION: these are static checks. The rules' *semantics* are not executed
 * here — that needs the Firestore emulator, which could not be downloaded in
 * this environment. See docs/internal/DATABASE.md § "Rules as migration".
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sandbox = { window: {} };
vm.createContext(sandbox);
vm.runInContext(readFileSync(resolve(ROOT, 'public/domain.js'), 'utf8'), sandbox, {
  filename: 'public/domain.js',
});
const D = sandbox.window.Domain;
const RULES = readFileSync(resolve(ROOT, 'firestore.rules'), 'utf8');

// ── Amounts (IV-1) ───────────────────────────────────────────────────────────
test('IV-1: rejects Infinity, which would poison every running-balance sum', () => {
  assert.equal(D.validateAmount(1e400).ok, false);
  assert.equal(D.validateAmount(Infinity).ok, false);
  assert.equal(D.validateAmount(-Infinity).ok, false);
});

test('IV-1: rejects NaN and trailing garbage', () => {
  for (const bad of [NaN, '100abc', 'abc', '', '1.2.3', '--5']) {
    assert.equal(D.validateAmount(bad).ok, false, `should reject ${JSON.stringify(bad)}`);
  }
});

test('IV-1: rejects zero and negatives', () => {
  for (const bad of [0, -1, '-500', 0.001]) {
    assert.equal(D.validateAmount(bad).ok, false, `should reject ${JSON.stringify(bad)}`);
  }
});

test('IV-1: enforces an upper bound', () => {
  assert.equal(D.validateAmount(D.LIMITS.AMOUNT_MAX).ok, true);
  assert.equal(D.validateAmount(D.LIMITS.AMOUNT_MAX + 1).ok, false);
});

test('IV-1: rounds money to 2dp', () => {
  assert.equal(D.validateAmount(450.556).value, 450.56);
  assert.equal(D.validateAmount('1,234.5').value, 1234.5);
});

// ── Names ────────────────────────────────────────────────────────────────────
test('category names keep spaces and punctuation', () => {
  assert.equal(D.validateCategoryName('Food & Dining').value, 'Food & Dining');
  assert.equal(D.validateCategoryName('Co-op Store').value, 'Co-op Store');
});

test('category names strip control characters but nothing else', () => {
  const withCtrl = 'Food' + String.fromCharCode(0) + ' & ' + String.fromCharCode(31) + 'Dining';
  assert.equal(D.validateCategoryName(withCtrl).value, 'Food & Dining');
});

test('IV-3: category names are length-bounded', () => {
  assert.equal(D.validateCategoryName('x'.repeat(D.LIMITS.CATEGORY_MAX)).ok, true);
  assert.equal(D.validateCategoryName('x'.repeat(D.LIMITS.CATEGORY_MAX + 1)).ok, false);
});

test('empty and whitespace-only names are rejected', () => {
  for (const bad of ['', '   ', null, undefined]) {
    assert.equal(D.validateCategoryName(bad).ok, false);
  }
});

test('IV-3: descriptions are length-bounded but may be empty', () => {
  assert.equal(D.validateDescription('').ok, true);
  assert.equal(D.validateDescription('x'.repeat(D.LIMITS.DESCRIPTION_MAX)).ok, true);
  assert.equal(D.validateDescription('x'.repeat(D.LIMITS.DESCRIPTION_MAX + 1)).ok, false);
});

// ── Dates (IV-2) ─────────────────────────────────────────────────────────────
test('IV-2: rejects impossible dates instead of rolling them over', () => {
  assert.equal(D.isRealDate(2026, 2, 31), false, '02/31 must not roll to Mar 3');
  assert.equal(D.isRealDate(2026, 4, 31), false, 'April has 30 days');
  assert.equal(D.isRealDate(2026, 13, 1), false);
  assert.equal(D.isRealDate(2026, 0, 1), false);
});

test('IV-2: accepts real dates including leap days', () => {
  assert.equal(D.isRealDate(2026, 2, 28), true);
  assert.equal(D.isRealDate(2024, 2, 29), true, '2024 is a leap year');
  assert.equal(D.isRealDate(2026, 2, 29), false, '2026 is not');
});

test('IV-2: bounds the year', () => {
  assert.equal(D.isRealDate(999999, 1, 1), false);
  assert.equal(D.isRealDate(1800, 1, 1), false);
  assert.equal(D.isRealDate(2026, 1, 1), true);
});

// ── Aggregate transaction validation ─────────────────────────────────────────
const goodTx = () => ({
  type: 'expense', category: 'Food & Dining', amount: 450,
  description: 'Lunch', selectedDate: new Date(2026, 2, 15, 12),
});

test('a well-formed transaction validates', () => {
  const r = D.validateTransaction(goodTx());
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.equal(r.value.amount, 450);
});

test('reports every error at once, not just the first', () => {
  const r = D.validateTransaction({ type: 'nope', category: '', amount: -1, description: '', selectedDate: 'x' });
  assert.equal(r.ok, false);
  assert.ok(r.errors.length >= 4, `expected >=4 errors, got ${r.errors.length}`);
});

test('type must be income or expense', () => {
  for (const bad of ['Income', 'EXPENSE', 'transfer', '', null]) {
    assert.equal(D.validateTransaction({ ...goodTx(), type: bad }).ok, false);
  }
});

test('DATA-7: a category outside the account is rejected when the set is known', () => {
  const known = ['Food & Dining', 'Transport'];
  assert.equal(D.validateTransaction(goodTx(), { knownCategories: known }).ok, true);
  const r = D.validateTransaction({ ...goodTx(), category: 'Nonexistent' }, { knownCategories: known });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some(e => e.includes('does not exist')));
});

test('an invalid date object is rejected', () => {
  assert.equal(D.validateTransaction({ ...goodTx(), selectedDate: new Date('nope') }).ok, false);
  assert.equal(D.validateTransaction({ ...goodTx(), selectedDate: '2026-03-15' }).ok, false);
});

// ── DATA-8: one set of defaults ──────────────────────────────────────────────
test('DATA-8: defaults are a single source and deep-cloned per call', () => {
  const a = D.cloneDefaults();
  const b = D.cloneDefaults();
  a.expense[0].name = 'MUTATED';
  assert.notEqual(b.expense[0].name, 'MUTATED', 'callers must not share state');
  assert.equal(b.expense[0].name, D.DEFAULT_CATEGORIES.expense[0].name);
});

test('DATA-8: every default category has name, color and budget', () => {
  for (const type of ['income', 'expense']) {
    for (const c of D.DEFAULT_CATEGORIES[type]) {
      assert.ok(c.name, 'name required');
      assert.match(c.color, /^#[0-9a-fA-F]{6}$/, `bad color on ${c.name}`);
      assert.ok('budget' in c, `budget key missing on ${c.name}`);
    }
  }
});

test('DATA-8: the "Other" catch-alls use the disambiguated names', () => {
  const names = t => D.DEFAULT_CATEGORIES[t].map(c => c.name);
  assert.ok(names('expense').includes('Other Expenses'));
  assert.ok(names('income').includes('Other Income'));
  assert.ok(!names('expense').includes('Other'), 'bare "Other" was the divergent third set');
});

// ── Client ↔ rules sync (SEC-7) ──────────────────────────────────────────────
test('SEC-7: firestore.rules mirrors the client limits exactly', () => {
  const pairs = [
    ['amountMin',      D.LIMITS.AMOUNT_MIN],
    ['amountMax',      D.LIMITS.AMOUNT_MAX],
    ['categoryMax',    D.LIMITS.CATEGORY_MAX],
    ['descriptionMax', D.LIMITS.DESCRIPTION_MAX],
    ['accountNameMax', D.LIMITS.ACCOUNT_NAME_MAX],
    ['pendingNameMax', D.LIMITS.PENDING_NAME_MAX],
  ];
  for (const [fn, expected] of pairs) {
    const m = RULES.match(new RegExp(`function\\s+${fn}\\(\\)\\s*\\{\\s*return\\s+([0-9.]+)`));
    assert.ok(m, `firestore.rules is missing function ${fn}()`);
    assert.equal(Number(m[1]), expected,
      `${fn}() = ${m[1]} in rules but ${expected} in domain.js — they must match`);
  }
});

test('SEC-7: every writable collection constrains its field set', () => {
  for (const col of ['transactions', 'pending', 'categories', 'settings', 'accounts', 'meta']) {
    const block = RULES.slice(RULES.indexOf(`match /${col}/`));
    assert.ok(block.includes('hasOnly'),
      `${col} must constrain its keys with hasOnly, or unknown fields can be written`);
  }
});

test('SEC-7: no rule grants unconditional access', () => {
  assert.ok(!/allow\s+[a-z, ]*:\s*if\s+true/.test(RULES), 'found an "if true" rule');
  assert.ok(!RULES.includes('{document=**}'), 'found a recursive wildcard');
});

test('SEC-7: transactions enforce type, money bounds and timestamps', () => {
  const block = RULES.slice(RULES.indexOf('match /transactions/'));
  assert.ok(block.includes("in ['income', 'expense']"), 'type enum not enforced');
  assert.ok(block.includes('isMoney(request.resource.data.amount)'), 'amount bounds not enforced');
  assert.ok(block.includes('isTime(request.resource.data.selectedDate)'), 'selectedDate type not enforced');
});

test('DATA-2: the legacy migration paths are gone from the rules', () => {
  assert.ok(!/match \/transactions\/\{transactionId\} \{[\s\S]{0,200}LEGACY/i.test(RULES));
  assert.ok(!RULES.includes('LEGACY'), 'legacy blocks should have been removed with the migration');
});

// ── Structured logging (§8 observability) ────────────────────────────────────
const logSandbox = { window: {}, console: { log(){}, info(){}, warn(){}, error(){}, debug(){} } };
vm.createContext(logSandbox);
vm.runInContext(readFileSync(resolve(ROOT, 'public/log.js'), 'utf8'), logSandbox, {
  filename: 'public/log.js',
});
const Log = logSandbox.window.Log;

test('LOG: secrets are redacted before reaching the console', () => {
  const out = Log.redact({
    password: 'hunter2', idToken: 'eyJ...', apiKey: 'AIza...',
    email: 'a@b.com', amount: 450, category: 'Food',
  });
  for (const k of ['password', 'idToken', 'apiKey', 'email']) {
    assert.equal(out[k], '[redacted]', `${k} must be redacted`);
  }
  assert.equal(out.amount, 450, 'non-secret fields must survive');
  assert.equal(out.category, 'Food');
});

test('LOG: redaction is case-insensitive and reaches nested objects', () => {
  const out = Log.redact({ outer: { ACCESSTOKEN: 'x', Refresh_Token: 'y', ok: 1 } });
  assert.equal(out.outer.ACCESSTOKEN, '[redacted]');
  assert.equal(out.outer.Refresh_Token, '[redacted]');
  assert.equal(out.outer.ok, 1);
});

test('LOG: Errors are flattened to name/message/code, not swallowed', () => {
  const e = new Error('boom'); e.code = 'permission-denied';
  const out = Log.redact({ error: e });
  assert.equal(out.error.message, 'boom');
  assert.equal(out.error.code, 'permission-denied');
});

test('LOG: redaction terminates on deeply nested input', () => {
  let deep = { v: 1 };
  for (let i = 0; i < 50; i++) deep = { nested: deep };
  assert.doesNotThrow(() => Log.redact(deep));
});

test('LOG: op() re-throws by default so failures cannot pass silently', async () => {
  await assert.rejects(
    () => Log.op('test', 'write', async () => { throw new Error('nope'); }),
    /nope/
  );
});

test('LOG: op() swallows only when explicitly told to', async () => {
  const r = await Log.op('test', 'write', async () => { throw new Error('nope'); },
                         { swallow: true, fallback: 'fb' });
  assert.equal(r, 'fb');
});

test('LOG: a run id is generated for correlating a session', () => {
  assert.match(Log.runId, /^[a-z0-9]{4,8}$/);
});
