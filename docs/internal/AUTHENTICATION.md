# Authentication & Authorization

Firebase Auth v10.8.0. No server, no roles, no custom claims. Authorization is entirely Firestore rules plus `uid` path scoping.

> **Updated 2026-12-19 (Phase 2).** The auth gate now lives in the committed, reviewable `scripts/gen-firebase-config.mjs`, which both CI and `npm run dev` call. It previously existed only as ~100 lines inside a Python heredoc in the deploy workflow — invisible to linting, diffing, review and local execution. Historical references to `firebase-deploy.yml:NNN` below describe the pre-fix state.

---

## Methods supported

| Method | Location | Notes |
|---|---|---|
| Email/password sign-in | `auth.js:63-79` | Errors mapped via the `ERR` table (`:3-17`) |
| Email/password sign-up | `auth.js:82-101` | Client validation only: non-empty, match, length ≥ 6 |
| Google OAuth | `auth.js:104-143` | **`signInWithPopup` only** |
| Password reset | `auth.js:146-243` | `sendPasswordResetEmail`, with resend |
| Password change | `app.js:705-742` | Correctly reauthenticates first (`:724-725`) |

Not implemented: email verification, MFA, account deletion (`deleteUser` is never called).

**`signInWithRedirect` and `getRedirectResult` are exported to `window` but never called** — verified by grep across all sources. There is no popup→redirect fallback, so Google sign-in simply fails in popup-hostile environments (iOS in-app browsers, strict blockers). `auth/popup-blocked` is a dead end.

---

## The auth gate

Page classification (`firebase-deploy.yml:105-109`) is pure substring matching on `location.pathname`:

```js
onLandingPage = _path.includes('landing') || _path === '/'
onLoginPage   = _path.includes('login')
onSetupPage   = _path.includes('category-setup')
onAppPage     = !onLandingPage && !onLoginPage && !onSetupPage   // catch-all
```

`onAppPage` being the negation means `404.html` and any unknown URL are treated as protected app pages.

The gate is a **one-shot latch** on `window._authHandled` — it acts only on the *first* `onAuthStateChanged` emission and ignores every later one:

| | landing | login | category-setup | app |
|---|---|---|---|---|
| **no user** | stay | stay | → landing | → landing |
| **user** | → index | → index | stay | **return** — loader stays, `app.js` owns it |

Other code sets `_authHandled = true` *before* navigating so the gate cannot fire a competing redirect (`auth.js:46-49`, `category-setup.js:407`).

---

## The race — FIXED 2026-12-19

The project fixed a sign-out race **four times** across three months (`24ace5b`, `389e80b`, `345b047`, `b77ae49`). The root cause is treating the first `onAuthStateChanged(null)` as authoritative, when Firebase restores a persisted session from IndexedDB asynchronously.

**What was fixed:**
- `345b047` — `landing.html:836-859` now awaits `firebaseReady`, fast-paths on `auth.currentUser`, unsubscribes after the first emission, and wraps everything in try/catch.
- `b77ae49` — `app.js:150-173` awaits `authStateReady()`, plus an `ft_uid` localStorage breadcrumb: on a `null` first emission, if `ft_uid` exists, sleep 600 ms and re-check `currentUser`. The sign-out handler clears `ft_uid` (`:604`) so the guard cannot mask a deliberate logout.

**What Phase 2 fixed (ROADMAP AUTH-1):**

The remaining instance was in the generated config itself. It armed an unconditional 5-second `setTimeout` at module load; if that fired before auth resolved it latched `_authHandled` and applied the **signed-out** policy, redirecting an authenticated user to `landing.html`. It had no `authStateReady()`, no `ft_uid` check and no try/catch — and because that module is evaluated *before* `app.js` and they share `_authHandled`, it **pre-empted the hardened guard in `app.js` entirely**.

The current gate (`scripts/gen-firebase-config.mjs`):

1. `await auth.authStateReady()` before routing, so the state is definitive rather than first-emission.
2. Reads `auth.currentUser` directly instead of racing the listener.
3. On a null result with an `ft_uid` breadcrumb present, waits 600 ms and re-checks — covering SDKs without `authStateReady`.
4. The fallback timer (now 10 s) **never redirects a remembered user**. It reveals the page and lets `app.js`'s own guard decide, so a network stall can no longer masquerade as a sign-out.
5. A follow-on `onAuthStateChanged` listener still ejects an open app page on a genuine sign-out or token revocation in another tab — the security property is preserved.

The failure mode was always fail-closed (toward logged-out), so this was an availability bug, not an auth bypass; Firestore rules remain the real boundary.

---

## Anti-FOUC machinery

Three mechanisms, one of them dead:

- **`#pageLoader`** — fixed overlay at `z-index:9999`. Carries an inline `animation: loader-out 0.4s linear 6s forwards`, so **it fades after 6 seconds regardless of auth state**.
- **`body.auth-pending`** (`index.html:103`, CSS `:31-37`) — the real guard. Hides `.container`, `.sidebar`, `.bottom-nav`, `.btn-settings` with `visibility:hidden` until `app.js:173`. A stalled auth therefore yields a blank themed page rather than an error.
- **`page-locked`** — was dead code (nothing added the class, no stylesheet defined it). **Removed in Phase 2.**

Two separate `hideLoader` functions exist — one module-scoped in the generated config, one global at `app.js:94`. On `index.html` with a signed-in user the gate deliberately returns without hiding, and `app.js` hides it once `_checkAllDataLoaded` sees categories + settings + transactions. Note `pending` is tracked but omitted from that condition (`app.js:187`).

---

## New-user flow

Detection is client-side and **inconsistent between providers**:
- **Google** — checks `getAdditionalUserInfo(result).isNewUser` (`auth.js:111`, `:132`).
- **Email/password** — no check at all; `auth.js:96` always routes to `category-setup.html`.

`category-setup.js:persist()` (`:359-414`) busy-waits up to 5 s for `auth.currentUser` (a polling substitute for `authStateReady()`), creates a `Main Account`, writes categories, and **writes the migration marker** so `migrateLegacyData()` skips.

**`setupCompleted: true` is written twice and read nowhere** — verified by grep. The real onboarding test is whether an account document exists, performed by `initAccounts()` (`app.js:4552`), which opens an in-app modal rather than routing back to the setup page. So a user who abandons setup is never sent back to it.

**`category-setup.html` is re-enterable by any signed-in user.** Visiting it again without `sessionStorage.pendingSetupAccountId` creates a **duplicate** "Main Account" and overwrites `meta/accounts.mainAccountId` (`category-setup.js:393-404`), orphaning the original account from the marker.

---

## Authorization model

`firestore.rules` with one helper:

```
function isOwner(userId) { return request.auth != null && request.auth.uid == userId; }
```

Applied to every subtree under `/users/{userId}`. Coverage is complete, there is no `{document=**}` wildcard, and `{userId}` is bound from the path, so cross-user access is impossible. **This part is correct.**

Client-side, every read/write builds `uid` from the authenticated `user` object — never from URL, localStorage, or input. The client-stored values are not authorization-bearing:

- `ft_uid` — only delays a redirect; tampering costs 600 ms.
- `activeAccountId_<uid>`, `pendingSetupAccountId` — select *which* document is addressed, but always under `users/{uid}/…`, so a forged value can only reach the same user's own data.
- `profileName_<uid>` — display only.

---

## Session handling

**Persistence is never configured** — no `setPersistence` call anywhere, so the SDK default `browserLocalPersistence` (IndexedDB, survives restart) applies. This is precisely what makes the async-restore race possible.

**Token refresh is implicit.** No `getIdToken()` call exists. `securetoken` and `identitytoolkit` are excluded from SW interception (`sw.js:38-39`), so refresh always hits the network. There is no handler for refresh failure or revocation; a mid-session revocation is caught on `index.html` but not on the other three pages, because `_authHandled` is already latched.

**Multi-tab.** Firestore uses `persistentMultipleTabManager` with leader election. Firebase syncs auth state between tabs, so signing out in one emits `null` in others — handled on `index.html`, ignored elsewhere for the same latching reason.

---

## Weaknesses

1. **The 5 s fallback can log out a valid session** (`firebase-deploy.yml:134-143`) — the unpatched remainder of the race above.
2. **Shared `_authHandled` lets the gate pre-empt `app.js`'s hardened guard.**
3. **Sign-out leaves per-user data on the device.** `app.js:601-607` clears only `skipDeleteConfirm` and `ft_uid`. Left behind: `profileName_<uid>`, `activeAccountId_<uid>`, `nlpEnabled`, and — most significantly — **the entire Firestore IndexedDB cache**. No `terminate()`/`clearIndexedDbPersistence()` call exists, so on a shared device the next person can read the previous user's cached transactions without credentials.
4. **Hard dependency on the generated config loading.** `app.js:136` dereferences `window.firebaseReady` at top level; if the file 404s or throws, it throws immediately and nothing redirects or hides the loader. Only `landing.html` handles this (try/catch at `:854`).
5. **`window.firebaseReady` is a false signal** — it is `Promise.resolve()` (`firebase-deploy.yml:102`) and guarantees nothing about auth state. `category-setup.js` compensates with a 5 s polling loop.
6. **No popup fallback for Google OAuth** (see above).
7. **Divergent new-user detection** between email and Google.
8. **Password policy is 6 characters, client-side only.** The strength meter (`app.js:679-703`) never blocks submission.
9. **No email verification gate** — unverified accounts get full data access immediately.
10. **Sign-out leaks the transaction and pending listeners** — `app.js:601-607` never unsubscribes them.
