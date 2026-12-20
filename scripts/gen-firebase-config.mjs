#!/usr/bin/env node
/**
 * Generates public/firebase-config.js.
 *
 * Previously this logic lived ONLY inside a Python heredoc in
 * .github/workflows/firebase-deploy.yml, which meant ~100 lines of production
 * auth routing were invisible to linting, diffing, review and local execution —
 * and the app could not run on a fresh clone at all. (ROADMAP: DEV-1, RC-1.)
 *
 * Values come from the environment, falling back to a local .env file so the
 * same script serves both CI and local development.
 *
 * Usage:
 *   node scripts/gen-firebase-config.mjs            # reads .env
 *   API_KEY=... AUTH_DOMAIN=... node scripts/...    # reads env (CI)
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT  = resolve(ROOT, 'public/firebase-config.js');

// ── Config resolution ────────────────────────────────────────────────────────
// CI supplies bare names (API_KEY); .env uses the VITE_FIREBASE_* names.
const KEYS = [
  ['apiKey',            'API_KEY',             'VITE_FIREBASE_API_KEY'],
  ['authDomain',        'AUTH_DOMAIN',         'VITE_FIREBASE_AUTH_DOMAIN'],
  ['projectId',         'PROJECT_ID',          'VITE_FIREBASE_PROJECT_ID'],
  ['storageBucket',     'STORAGE_BUCKET',      'VITE_FIREBASE_STORAGE_BUCKET'],
  ['messagingSenderId', 'MESSAGING_SENDER_ID', 'VITE_FIREBASE_MESSAGING_SENDER_ID'],
  ['appId',             'APP_ID',              'VITE_FIREBASE_APP_ID'],
  ['measurementId',     'MEASUREMENT_ID',      'VITE_FIREBASE_MEASUREMENT_ID'],
];

function readDotEnv() {
  const p = resolve(ROOT, '.env');
  if (!existsSync(p)) return {};
  const out = {};
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return out;
}

const dotenv = readDotEnv();
const config = {};
const missing = [];
for (const [field, ciName, envName] of KEYS) {
  const v = process.env[ciName] ?? process.env[envName] ?? dotenv[envName] ?? dotenv[ciName];
  if (!v) missing.push(`${ciName} (or ${envName})`);
  config[field] = v;
}
if (missing.length) {
  console.error('[gen-firebase-config] Missing required values:\n  - ' + missing.join('\n  - '));
  console.error('\nSet them in the environment, or create a .env with the VITE_FIREBASE_* names.');
  process.exit(1);
}

// A Firebase web apiKey is a public project identifier, not a secret — it ships
// to every browser by design. It is kept out of the repo only to avoid
// publishing project identifiers, not as a security control.
const j = (s) => JSON.stringify(String(s));

const file = `// GENERATED FILE — do not edit.
// Source: scripts/gen-firebase-config.mjs  (run \`npm run gen:config\`)
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js';
import {
  getAuth, onAuthStateChanged,
  signInWithEmailAndPassword, createUserWithEmailAndPassword,
  signInWithPopup, signInWithRedirect, getRedirectResult,
  GoogleAuthProvider, signOut as fbSignOut, getAdditionalUserInfo,
  sendPasswordResetEmail, reauthenticateWithCredential,
  updatePassword, EmailAuthProvider
} from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js';
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, doc, getDoc, setDoc, addDoc, deleteDoc,
  query, orderBy, onSnapshot, serverTimestamp, writeBatch
} from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js';

const firebaseConfig = {
  apiKey:            ${j(config.apiKey)},
  authDomain:        ${j(config.authDomain)},
  projectId:         ${j(config.projectId)},
  storageBucket:     ${j(config.storageBucket)},
  messagingSenderId: ${j(config.messagingSenderId)},
  appId:             ${j(config.appId)},
  measurementId:     ${j(config.measurementId)}
};

const app  = initializeApp(firebaseConfig);
const auth = getAuth(app);

// Firestore with offline persistence. Writes made while offline are queued in
// IndexedDB and auto-synced the moment the user comes back online.
const db = initializeFirestore(app, {
  localCache: persistentLocalCache({
    tabManager: persistentMultipleTabManager()
  })
});

window.auth = auth;
window.db   = db;
window.onAuthStateChanged             = onAuthStateChanged;
window.signInWithEmailAndPassword     = signInWithEmailAndPassword;
window.createUserWithEmailAndPassword = createUserWithEmailAndPassword;
window.signInWithPopup                = signInWithPopup;
window.signInWithRedirect             = signInWithRedirect;
window.getRedirectResult              = getRedirectResult;
window.GoogleAuthProvider             = GoogleAuthProvider;
window.getAdditionalUserInfo          = getAdditionalUserInfo;
window.fbSignOut                      = fbSignOut;
window.signOutFirebase                = fbSignOut;
window.sendPasswordResetEmail         = sendPasswordResetEmail;
window.reauthenticateWithCredential   = reauthenticateWithCredential;
window.updatePassword                 = updatePassword;
window.EmailAuthProvider              = EmailAuthProvider;
window.collection    = collection;   window.doc         = doc;
window.getDoc        = getDoc;       window.setDoc      = setDoc;
window.addDoc        = addDoc;       window.deleteDoc   = deleteDoc;
window.query         = query;        window.orderBy     = orderBy;
window.onSnapshot    = onSnapshot;   window.serverTimestamp = serverTimestamp;
window.writeBatch    = writeBatch;
// app.js gates its entire boot on this. Dropping it in the YAML-to-script
// extraction is what took production down on 2026-12-20: app.js:166 does
// window.firebaseReady.then(...), which threw TypeError, so body.auth-pending
// was never removed and the page stayed blank after the loader faded.
// test/config.test.mjs now asserts every window.* global app.js consumes is
// emitted here.
window.firebaseReady = Promise.resolve();
window._authHandled  = false;

const _path         = window.location.pathname;
const onLandingPage = _path.includes('landing') || _path === '/';
const onLoginPage   = _path.includes('login');
const onSetupPage   = _path.includes('category-setup');
const onAppPage     = !onLandingPage && !onLoginPage && !onSetupPage;

function hideLoader() {
  const l = document.getElementById('pageLoader');
  if (l) { l.style.opacity = '0'; setTimeout(() => l.remove(), 300); }
}

function route(user) {
  if (window._authHandled) return;
  window._authHandled = true;

  if (!user) {
    if (onAppPage || onSetupPage) { window.location.replace('landing.html'); return; }
    hideLoader();
    return;
  }
  if (onLoginPage || onLandingPage) { window.location.replace('index.html'); return; }
  if (onAppPage) return;   // app.js owns the loader from here
  hideLoader();
}

// ── Auth gate ────────────────────────────────────────────────────────────────
// ROADMAP AUTH-1 / RC-1. The previous gate acted on the FIRST onAuthStateChanged
// emission and armed an unconditional 5s timer that redirected to landing.html.
// Firebase restores a persisted session from IndexedDB asynchronously, so on a
// slow network that timer fired first and signed out a valid session — the same
// bug fixed four times elsewhere (24ace5b, 389e80b, 345b047, b77ae49) but never
// here. Because this module evaluates before app.js and they share
// _authHandled, it pre-empted app.js's own hardened guard entirely.
//
// Fixed by (a) awaiting authStateReady() so the state is definitive, and
// (b) keeping an ft_uid breadcrumb so a null first emission on an SDK without
// authStateReady gets a second chance before we treat it as a sign-out.
const _resolveAuth = async () => {
  if (typeof auth.authStateReady === 'function') {
    try { await auth.authStateReady(); } catch (_) { /* fall through */ }
  }

  let user = auth.currentUser;

  // Breadcrumb retry: we previously saw this user signed in on this device.
  // A null here is more likely a slow restore than a real sign-out.
  if (!user) {
    let remembered = null;
    try { remembered = localStorage.getItem('ft_uid'); } catch (_) {}
    if (remembered) {
      await new Promise(r => setTimeout(r, 600));
      user = auth.currentUser;
    }
  }

  if (user) { try { localStorage.setItem('ft_uid', user.uid); } catch (_) {} }
  route(user);
};

_resolveAuth();

// Last-resort fallback, only if authStateReady() never settles (network stall).
// Unlike the previous version this NEVER redirects a remembered user to
// landing.html — it reveals the page and lets app.js's own guard decide, so a
// network stall can no longer masquerade as a sign-out.
setTimeout(() => {
  if (window._authHandled) return;
  let remembered = null;
  try { remembered = localStorage.getItem('ft_uid'); } catch (_) {}
  if (remembered) { window._authHandled = true; hideLoader(); return; }
  route(null);
}, 10000);

// Keep routing honest after the initial resolution: a genuine sign-out (or a
// revoked token) in another tab must still eject an open app page.
onAuthStateChanged(auth, (user) => {
  if (!window._authHandled) return;   // initial resolution owns the first call
  if (user) { try { localStorage.setItem('ft_uid', user.uid); } catch (_) {} return; }
  try { localStorage.removeItem('ft_uid'); } catch (_) {}
  if (onAppPage || onSetupPage) window.location.replace('landing.html');
});
`;

writeFileSync(OUT, file, 'utf8');
console.log(`[gen-firebase-config] wrote ${OUT} (${file.length} bytes)`);
