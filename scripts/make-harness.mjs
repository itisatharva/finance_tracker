#!/usr/bin/env node
/**
 * Builds a throwaway visual-QA harness in /tmp.
 *
 * The dashboard is where every risky Phase 4/5 change landed, but the auth gate
 * redirects away from it without a real Firebase session. This copies public/
 * to a temp directory and swaps ONLY firebase-config.js for a stub, so the real
 * styles.css, app.js, domain.js, ui.js and markup all execute unchanged.
 *
 * The sample data lives exclusively in /tmp and is never written into public/ —
 * Phase 5's rule against hardcoded sample data in production interfaces stands.
 *
 * Usage: node scripts/make-harness.mjs [outDir]
 */
import { cpSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = process.argv[2] || '/tmp/ft-harness';

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
cpSync(resolve(ROOT, 'public'), OUT, { recursive: true });

const STUB = `/* VISUAL-QA HARNESS STUB — /tmp only, never shipped.
   Replaces firebase-config.js so the dashboard renders without a live session.
   Everything else (styles.css, app.js, domain.js, ui.js) is the real file. */

const now = Date.now();
const day = 86400000;
const ts = (ms) => ({ toDate: () => new Date(ms), seconds: Math.floor(ms / 1000) });

const CATS = {
  expense: [
    { name: 'Food & Dining',     color: '#E84545', budget: 8000 },
    { name: 'Transport',         color: '#f97316', budget: 3000 },
    { name: 'Shopping',          color: '#ec4899', budget: null },
    { name: 'Bills & Utilities', color: '#f59e0b', budget: 5000 },
    { name: 'Entertainment',     color: '#a855f7', budget: 2000 },
    { name: 'Other Expenses',    color: '#6b7280', budget: null },
  ],
  income: [
    { name: 'Salary',       color: '#00C97A', budget: null },
    { name: 'Freelance',    color: '#3b82f6', budget: null },
    { name: 'Other Income', color: '#6366f1', budget: null },
  ],
};

const TX = [
  ['expense','Food & Dining',   450,'Lunch at Dominos',          0],
  ['expense','Transport',       280,'Uber to office',            0],
  ['expense','Food & Dining',   120,'Morning chai',              1],
  ['income', 'Salary',        85000,'November salary',           1],
  ['expense','Bills & Utilities',2400,'Electricity bill',        2],
  ['expense','Shopping',       3200,'Winter jacket',             3],
  ['expense','Entertainment',   899,'Streaming subscription',    4],
  ['expense','Food & Dining',  1850,'Groceries — DMart',         5],
  ['expense','Transport',      1200,'Monthly metro pass',        6],
  ['income', 'Freelance',     12000,'Logo design project',       7],
  ['expense','Food & Dining',   640,'Dinner with family',        8],
  ['expense','Other Expenses',  350,'Stationery',                9],
  // LAST MONTH — exercises the delta baseline and an over-budget row.
  ['expense','Food & Dining',  9200,'Groceries (last month)',     32],
  ['expense','Transport',       900,'Cabs (last month)',          33],
  ['income', 'Salary',        85000,'October salary',             34],
  ['expense','Bills & Utilities',2100,'Electricity (last month)', 35],
].map((r, i) => {
  const [type, category, amount, description, ago] = r;
  return {
    id: 'tx' + i,
    data: () => ({ type, category, amount, description,
      selectedDate: ts(now - ago * day), createdAt: ts(now - ago * day) }),
    metadata: { hasPendingWrites: false, fromCache: false },
  };
});

const PENDING = [
  { id: 'p1', data: () => ({ name: 'Rahul — split dinner', amount: 820,  createdAt: ts(now - day) }),
    metadata: { hasPendingWrites: false, fromCache: false } },
  { id: 'p2', data: () => ({ name: 'Office reimbursement', amount: 2400, createdAt: ts(now - 2*day) }),
    metadata: { hasPendingWrites: false, fromCache: false } },
];

const ACCOUNTS = [
  { id: 'acct1', data: () => ({ name: 'HDFC Savings', createdAt: ts(now - 90*day) }),
    metadata: { hasPendingWrites: false, fromCache: false } },
  { id: 'acct2', data: () => ({ name: 'ICICI Salary', createdAt: ts(now - 60*day) }),
    metadata: { hasPendingWrites: false, fromCache: false } },
];

const snap = (docs) => ({ docs, empty: docs.length === 0, size: docs.length,
                          metadata: { fromCache: false, hasPendingWrites: false },
                          forEach: (f) => docs.forEach(f) });

const which = (ref) => (ref && ref.__kind) || '';

window.auth = {
  currentUser: { uid: 'harness-uid', email: 'you@example.com', displayName: 'Harness User',
                 photoURL: null, providerData: [{ providerId: 'password' }],
                 metadata: { creationTime: new Date(now - 180*day).toUTCString(),
                             lastSignInTime: new Date(now).toUTCString() } },
  authStateReady: async () => {},
};
window.db = { __db: true };

window.onAuthStateChanged = (a, cb) => { setTimeout(() => cb(window.auth.currentUser), 0); return () => {}; };
window.collection = (_db, ...path) => ({ __kind: path[path.length - 1], __path: path.join('/') });
window.doc = (...a) => {
  const p = a.filter(x => typeof x === 'string');
  return { __kind: p[p.length - 1] || 'doc', __path: p.join('/'), id: 'stub' };
};
window.query   = (ref) => ref;
window.orderBy = () => ({});
window.getDoc  = async (ref) => {
  const k = which(ref);
  if (k === 'data')    return { exists: () => true, data: () => CATS };
  if (k === 'general') return { exists: () => true, data: () => ({ startingBalance: 25000 }) };
  return { exists: () => false, data: () => ({}) };
};
window.onSnapshot = (ref, cb) => {
  const k = which(ref);
  const docs = k === 'transactions' ? TX : k === 'pending' ? PENDING : k === 'accounts' ? ACCOUNTS : [];
  setTimeout(() => cb(snap(docs)), 30);
  return () => {};
};
window.setDoc = async () => {}; window.addDoc = async () => ({ id: 'new' });
window.deleteDoc = async () => {}; window.writeBatch = () => ({ set(){}, delete(){}, commit: async () => {} });
window.serverTimestamp = () => ts(now);
window.fbSignOut = async () => {}; window.signOutFirebase = window.fbSignOut;
window.GoogleAuthProvider = function () {};
['signInWithEmailAndPassword','createUserWithEmailAndPassword','signInWithPopup',
 'signInWithRedirect','getRedirectResult','getAdditionalUserInfo','sendPasswordResetEmail',
 'reauthenticateWithCredential','updatePassword'].forEach(n => { window[n] = async () => ({}); });
window.EmailAuthProvider = { credential: () => ({}) };

try { localStorage.setItem('activeAccountId_harness-uid', 'acct1'); } catch (e) {}
window.firebaseReady = Promise.resolve();   // app.js awaits this at boot
window._authHandled = true;   // suppress the real gate's redirect
`;

writeFileSync(resolve(OUT, 'firebase-config.js'), STUB);
// The service worker would cache the harness and confuse later runs.
writeFileSync(resolve(OUT, 'sw.js'), '/* disabled in harness */');
console.log(OUT);
