/* ──────────────────────────────────────────────────────────────────────────
   Domain rules — the single source of truth for this app's business logic.

   Loaded as a classic script before app.js and category-setup.js.

   WHY THIS FILE EXISTS
   --------------------
   There is no backend. The browser writes to Firestore directly, so
   firestore.rules is the only trust boundary. Before this file:

     - the same business rules were implemented 0-3 times, inconsistently
       (ROADMAP RC-8). Default categories existed in THREE places that
       disagreed (DATA-8); amount validation was a bare `!amount || amount<=0`
       repeated at five call sites with no upper bound (IV-1); CSV dates
       accepted 02/31 and unbounded years (IV-2).
     - firestore.rules validated nothing but ownership (SEC-7/FS-2), so any
       value the UI rejected could still be written straight through the SDK.

   The constants in LIMITS are mirrored into firestore.rules. If you change a
   limit here you MUST change it there too — client validation is a UX
   affordance, the rules are the actual enforcement. test/domain.test.mjs
   asserts the two stay in sync.
   ────────────────────────────────────────────────────────────────────────── */
(function (root) {
  'use strict';

  /* Mirrored in firestore.rules — keep in sync. */
  const LIMITS = {
    AMOUNT_MIN:       0.01,
    AMOUNT_MAX:       1e12,     // ₹1 trillion. Guards Infinity/1e308 poisoning
                                // every running-balance and chart computation.
    CATEGORY_MAX:     64,
    DESCRIPTION_MAX:  500,
    ACCOUNT_NAME_MAX: 64,
    PENDING_NAME_MAX: 100,
    BUDGET_MAX:       1e12,
    YEAR_MIN:         1970,
    YEAR_MAX:         2200,
  };

  const TX_TYPES = ['income', 'expense'];

  /* C0 controls + DEL, written as escapes so this file contains no literal
     control bytes — those are invisible in diffs and break naive tooling.
     Strips control characters ONLY, never spaces or punctuation, which
     category names legitimately contain ('Food & Dining', 'Co-op'). */
  const CONTROL_CHARS = new RegExp('[\\u0000-\\u001F\\u007F]', 'g');

  /* DATA-8: previously defined three times — app.js DEFAULT_CATEGORIES,
     category-setup.js DEFAULTS, and an inline fallback inside
     loadCategories() that used 'Other' instead of 'Other Expenses'/'Other
     Income', omitted `budget`, and omitted Gift — and then PERSISTED itself,
     so accounts created down that path were permanently different. */
  const DEFAULT_CATEGORIES = {
    expense: [
      { name: 'Food & Dining',     color: '#E84545', budget: null },
      { name: 'Transport',         color: '#f97316', budget: null },
      { name: 'Shopping',          color: '#ec4899', budget: null },
      { name: 'Bills & Utilities', color: '#f59e0b', budget: null },
      { name: 'Entertainment',     color: '#a855f7', budget: null },
      { name: 'Healthcare',        color: '#14b8a6', budget: null },
      { name: 'Education',         color: '#3b82f6', budget: null },
      { name: 'Travel',            color: '#06b6d4', budget: null },
      { name: 'Other Expenses',    color: '#6b7280', budget: null },
    ],
    income: [
      { name: 'Salary',       color: '#0FA974', budget: null },
      { name: 'Freelance',    color: '#3b82f6', budget: null },
      { name: 'Business',     color: '#8b5cf6', budget: null },
      { name: 'Investment',   color: '#06b6d4', budget: null },
      { name: 'Gift',         color: '#ec4899', budget: null },
      { name: 'Other Income', color: '#6366f1', budget: null },
    ],
  };

  const cloneDefaults = () => ({
    expense: DEFAULT_CATEGORIES.expense.map(c => ({ ...c })),
    income:  DEFAULT_CATEGORIES.income.map(c => ({ ...c })),
  });

  // ── Primitives ─────────────────────────────────────────────────────────────

  /* IV-1: the old check was `!amount || amount <= 0` after a bare parseFloat.
     That accepts "100abc" as 100, accepts 1e400 (Infinity, which poisons every
     downstream sum), and has no upper bound. */
  function parseAmount(raw) {
    if (typeof raw === 'number') {
      return Number.isFinite(raw) ? raw : NaN;
    }
    const s = String(raw == null ? '' : raw).trim().replace(/,/g, '');
    if (!/^-?\d*\.?\d+$/.test(s)) return NaN;   // reject trailing garbage
    const n = Number(s);
    return Number.isFinite(n) ? n : NaN;
  }

  function validateAmount(raw) {
    const n = parseAmount(raw);
    if (Number.isNaN(n))        return { ok: false, error: 'Enter a valid number.' };
    if (n < LIMITS.AMOUNT_MIN)  return { ok: false, error: 'Amount must be greater than zero.' };
    if (n > LIMITS.AMOUNT_MAX)  return { ok: false, error: 'Amount is too large.' };
    return { ok: true, value: Math.round(n * 100) / 100 };   // 2dp, money
  }

  function validateBudget(raw) {
    if (raw === '' || raw == null) return { ok: true, value: null };
    const n = parseAmount(raw);
    if (Number.isNaN(n))       return { ok: false, error: 'Budget must be a number.' };
    if (n < 0)                 return { ok: false, error: 'Budget cannot be negative.' };
    if (n > LIMITS.BUDGET_MAX) return { ok: false, error: 'Budget is too large.' };
    return { ok: true, value: Math.round(n * 100) / 100 };
  }

  function validateName(raw, max, label) {
    const s = String(raw == null ? '' : raw).replace(CONTROL_CHARS, '').trim();
    if (!s)        return { ok: false, error: `${label} is required.` };
    if (s.length > max) return { ok: false, error: `${label} must be ${max} characters or fewer.` };
    return { ok: true, value: s };
  }

  const validateCategoryName = (v) => validateName(v, LIMITS.CATEGORY_MAX, 'Category name');
  const validateAccountName  = (v) => validateName(v, LIMITS.ACCOUNT_NAME_MAX, 'Account name');
  const validatePendingName  = (v) => validateName(v, LIMITS.PENDING_NAME_MAX, 'Name');

  function validateDescription(raw) {
    const s = String(raw == null ? '' : raw).replace(CONTROL_CHARS, '').trim();
    if (s.length > LIMITS.DESCRIPTION_MAX) {
      return { ok: false, error: `Note must be ${LIMITS.DESCRIPTION_MAX} characters or fewer.` };
    }
    return { ok: true, value: s };
  }

  const isTxType = (t) => TX_TYPES.indexOf(t) !== -1;

  /* Duck-typed rather than `instanceof Date`: instanceof compares against one
     realm's Date constructor, so it returns false for a Date created in an
     iframe, a worker, or a test sandbox. The brand check works everywhere. */
  const isDate = (v) => Object.prototype.toString.call(v) === '[object Date]';

  /* IV-2: the old CSV check accepted day 1-31 for any month and any year, so
     02/31/2026 silently rolled forward to Mar 3 and 12/01/999999 was accepted.
     Round-tripping through Date catches the rollover. */
  function isRealDate(year, month, day) {
    if (![year, month, day].every(Number.isInteger)) return false;
    if (year < LIMITS.YEAR_MIN || year > LIMITS.YEAR_MAX) return false;
    if (month < 1 || month > 12 || day < 1 || day > 31)   return false;
    const d = new Date(year, month - 1, day, 12, 0, 0);
    return d.getFullYear() === year && d.getMonth() === month - 1 && d.getDate() === day;
  }

  // ── Aggregate ──────────────────────────────────────────────────────────────

  /* One definition of "is this transaction valid", used by the manual form,
     the NLP path, the edit paths and CSV import. Returns every error rather
     than the first, so a form can show them all at once. */
  function validateTransaction(tx, opts) {
    const o = opts || {};
    const errors = [];
    const out = {};

    if (!isTxType(tx.type)) errors.push('Type must be income or expense.');
    else out.type = tx.type;

    const cat = validateCategoryName(tx.category);
    if (!cat.ok) errors.push(cat.error);
    else {
      out.category = cat.value;
      // Cross-check against the account's real categories when supplied.
      // CSV import previously accepted any string here, producing rows that
      // render but are mis-grouped in every analytics view (DATA-7/J).
      if (Array.isArray(o.knownCategories) && o.knownCategories.length &&
          o.knownCategories.indexOf(cat.value) === -1) {
        errors.push(`Category "${cat.value}" does not exist in this account.`);
      }
    }

    const amt = validateAmount(tx.amount);
    if (!amt.ok) errors.push(amt.error);
    else out.amount = amt.value;

    const desc = validateDescription(tx.description);
    if (!desc.ok) errors.push(desc.error);
    else out.description = desc.value;

    if (!isDate(tx.selectedDate) || Number.isNaN(tx.selectedDate.getTime())) {
      errors.push('Pick a valid date.');
    } else {
      out.selectedDate = tx.selectedDate;
    }

    return errors.length ? { ok: false, errors } : { ok: true, value: out };
  }

  root.Domain = {
    LIMITS, TX_TYPES, DEFAULT_CATEGORIES, cloneDefaults,
    parseAmount, validateAmount, validateBudget, isDate,
    validateName, validateCategoryName, validateAccountName, validatePendingName,
    validateDescription, isTxType, isRealDate, validateTransaction,
  };
})(typeof window !== 'undefined' ? window : globalThis);
