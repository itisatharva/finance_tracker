# Project Workflows

End-to-end traces across files. Known failure modes are marked **⚠** inline at the step where they occur; items fixed in Phases 2-4 are marked **✅** and kept, because the reason each one happened is the useful part.

**Last reconciled:** 2026-12-20 (after Phase 4).

---

## W1 — Cold start, returning user

```
index.html:16   pwa.js            → SW registration
index.html:17   inline IIFE       → data-theme stamped before paint
index.html:103  <body auth-pending> chrome hidden via visibility:hidden
index.html:854  nlp.js            → window.NLP defined
index.html:856  firebase-config.js → SDK import, ~25 window globals, auth gate armed
index.html:857  app.js            → app.js:136 dereferences window.firebaseReady
```

1. Generated config arms `onAuthStateChanged` + a 5 s `setTimeout` (`firebase-deploy.yml:111-143`).
2. First emission latches `window._authHandled`. Signed-in on an app page → the gate **returns without hiding the loader**, handing ownership to `app.js`.
3. `app.js:150` awaits `authStateReady()`; on a `null` first emission with `localStorage.ft_uid` present it sleeps 600 ms and re-checks (`:158-165`).
4. `uid` set, `ft_uid` written, `body.auth-pending` removed (`:170-173`).
5. `initAccounts()` → pick active account from `localStorage['activeAccountId_'+uid]` → `listenAccounts()`. *(`migrateLegacyData()` was deleted in Phase 3, DATA-2.)*
6. `loadCategories()`, `loadSettings()`, `listenTransactions()`, `listenPending()`.
7. `window._checkAllDataLoaded` (`:183`) waits for categories + settings + transactions, then `setTimeout(hideLoader, 80)`.

**✅ FIXED (Phase 2, AUTH-1).** The gate now awaits `authStateReady()` and its fallback never redirects a remembered user. It previously armed an unconditional 5 s timer with no `authStateReady` and no `ft_uid` check, and — because it evaluates before `app.js` and they share `_authHandled` — pre-empted the hardened guard entirely, so a slow network signed out a valid session.
**⚠** `pending` is tracked in `_dataLoaded` but omitted from the gate condition (`:187`).
**⚠** If `firebase-config.js` is missing, `app.js` throws and the page stays blank; `#pageLoader` self-fades after 6 s, hiding the failure. Run `npm run gen:config`.

---

## W2 — Sign-up → onboarding

| Path | Routing decision |
|---|---|
| Email/password (`auth.js:82-101`) | **Always** → `category-setup.html` (`:96`) — no `isNewUser` check |
| Google (`auth.js:104-143`) | `getAdditionalUserInfo(result).isNewUser` → setup, else `index.html` |

`category-setup.js:persist()`: busy-waits up to 5 s for `auth.currentUser` → if `sessionStorage.pendingSetupAccountId` exists, writes categories there; otherwise creates `Main Account` and writes categories → sets `_authHandled` → `replace('index.html')`.

**⚠** `setupCompleted: true` is written twice and read nowhere. The real onboarding test is whether an account document exists (`app.js:4552`).
**⚠** The page is re-enterable by any signed-in user; revisiting without `pendingSetupAccountId` creates a **duplicate** `Main Account` and overwrites `meta/accounts.mainAccountId`.
**⚠** A user who abandons setup is never routed back — `initAccounts` shows an in-app modal instead. *(The modal no longer uses a different default set: DATA-8 collapsed all three onto `Domain.cloneDefaults()` in Phase 3.)*

---

## W3 — Add a transaction via NLP

```
input → doNlpParse (app.js:1988)            [sheet duplicate: doSheetNlpParse :2127]
      → NLP.parse (nlp.js:286)
          splitItems (:230) → tokenize (:19) → tfidfVector (:34)
          extractAmounts (:90) → extractDate (:110)
          predict (:64) → detectType (:194) → extractNote (:206)
      → filter amount > 0 (app.js:1996)
      → matchToUserCategories (nlp.js:538) per item
          matched (score ≥ 0.51) → adopt user category
          unmatched            → _processCatSuggestionQueue (app.js:1880)
      → 1 result  → prefill add-tx sheet
        N results → showPreview + "Log all" → addDoc per row
```

The write races an 800 ms timer for offline feedback (`app.js:2417-2432`).

**⚠** The gate is **name similarity, not model confidence** — `tx.confidence` is display-only.
**⚠** Amounts: `2k` → 2, `1.5 lakh` → 1.5, >6 digits → rejected entirely.
**⚠** On Safari < 16.4 the regex lookbehind throws at parse time and `window.NLP` never exists.
**⚠** A new category is appended to the user's list but the **model is never updated** — it still predicts only its 29 baked-in classes.
**✅ FIXED (Phase 2, SEC-1/6).** `tx.category` and `tx.note` reached `innerHTML` unescaped; all sinks now route through `esc()` and a lint rule blocks regression.

---

## W4 — Delete with undo

1. `confirmDeleteTx(id)` (`app.js:2844`) — flushes any *older* pending undo with an immediate `deleteDoc` (`:2846-2853`).
2. Snapshots the transaction, sets `_undoPendingId`, animates the row out, shows the snackbar.
3. **Nothing is written to Firestore.** The row is hidden purely by client-side filtering in `renderTxList` (`:2612`) and `renderAllTxList` (`:2703`).
4. `_undoTimer` (`:2865`) fires at 4 s → real `deleteDoc(txDocRef(id))`.
5. Undo (`_undoDelete`, `:2875`) clears the timer, re-renders, then defensively `setDoc`s the snapshot back.

**✅ FIXED (Phase 2, DATA-5).** `_flushPendingDelete()` now runs on `beforeunload` and in the sign-out path. Previously reload, navigation or sign-out silently cancelled the delete while the UI had already shown the row removed.
**✅ FIXED (Phase 2, DATA-4).** The document ref is captured synchronously at delete time. It previously resolved `activeAccountId` at fire time, so switching accounts mid-window aimed `deleteDoc` at a non-existent document — a silent no-op that left the transaction in place.
**⚠** The restore is a non-merging `setDoc`, overwriting any concurrent edit from another device.

---

## W4a — Filtering the transaction list  *(added Phase 4)*

```
#txSearchInput / #txCategoryFilter / #txTypeFilter / #txDateFrom / #txDateTo
      → renderAllTxList._fp = null  → renderAllTxList()
      → txSorted(transactions)      [cached by _txVersion]
      → drop _undoPendingId
      → date range  (local Y-M-D keys, so no timezone drift)
      → category → type → search
      → keyed DOM reconciliation by data-tx-id
```

All filtering is **in-memory**; there is no server-side query. The date range was
previously markup with **zero handlers** — two visible, inert inputs — and is now wired,
with "Clear dates" appearing only when a range is set.

**⚠** Filtering scales with total document count, not displayed rows (API_REFERENCE.md § Query patterns).

---

## W5 — CSV import

`parseCSV(csv, { knownCategories })` → returns `{ rows, errors }` → preview first 10 rows → `writeBatch` in chunks of 500, 100 ms between batches.

Validation runs through `Domain`, so CSV enforces exactly the same rules as the manual form: type enum, amount bounds, a **real** calendar date, category existence, and description length. **Each rejected row reports its line number and reason** — previously every failure was a silent `continue`.

**✅ FIXED (Phase 3, DATA-7).** Categories are cross-checked against the account.
**✅ FIXED (Phase 2, IV-4).** `splitCsvLine()` honours RFC-4180 quoting.
**✅ FIXED (Phase 3, IV-1).** Amounts route through `Domain.validateAmount`.
**✅ FIXED (Phase 3, IV-2).** `Domain.isRealDate()` rejects rollover dates; year bounded 1970-2200.
**✅ PARTLY FIXED (Phase 2, DATA-6).** Partial failure is now terminal and visible and the modal no longer auto-closes. **⚠ Still true:** a failed batch loses its 500 rows and there is no automatic retry — deliberate, since writes are not idempotent.
**✅ FIXED (Phase 2, DATA-4).** The target collection is bound once before any write.
**✅ FIXED (Phase 2, SEC-3).** The preview escapes every field — this was the only third-party-supplied XSS vector in the app.

---

## W6 — CSV export

`app.js:490-530`, client-side only from the in-memory array. Columns `Date,Type,Category,Amount,Description`, date `MM/DD/YYYY` — round-trip compatible with `parseCSV`.

**✅ FIXED (Phase 2, SEC-5).** Every field now goes through `csvCell()`, which quotes and neutralises formula triggers. Previously only `description` was quoted and `tx.category` was raw, so `=HYPERLINK(...)` executed on open — and quoting alone would not have prevented that.
**⚠** Exports the active account only.

---

## W7 — Account switch

`switchAccount(id)` (`app.js:4643`): guard on `id === activeAccountId` → fade → **`await sleep(180)`** → unsubscribe transactions + pending → reset state and all caches → bump `_txVersion` → set `activeAccountId` + localStorage → monkey-patch `window._checkAllDataLoaded` → reload categories/settings → re-attach listeners.

**⚠** The guard precedes the `await`, and `listenAccounts` calls `switchAccount` **un-awaited** (`:4603`). Two switches inside 180 ms both proceed, resolving into shared globals in arbitrary order.
**⚠** The monkey-patch is unwound only on the success path — an interrupted switch leaves a permanently growing wrapper chain.
**⚠** `activeAccountId` is device-local; a second device falls back to `accounts[0]` by document-ID order.

---

## W8 — Account delete

`confirmDeleteAccount` (`app.js:4865`) blocks deleting the last account → `_deleteAccount` (`:4875`) switches away if active → cascades `['transactions','pending']` (`:4881`) in 500-doc batches → `deleteDoc` on the account.

**⚠** `categories/data` and `settings/general` are **not** cascaded. Firestore keeps subcollections when the parent is deleted, so they survive forever, unreachable. The dialog explicitly promises categories are deleted (`:4869`) — false.
**⚠** Not transactional: a mid-way failure leaves a partially-emptied but live account.

---

## W9 — Deploy

```
push to main
 → generate public/firebase-config.js from 7 secrets (firebase-deploy.yml:21-156)
 → sed BUILD_TIMESTAMP → UTC timestamp in sw.js (:159-163)
 → FirebaseExtended/action-hosting-deploy@v0, channelId: live (:165-171)
```

Client-side: new `sw.js` (never HTTP-cached) → install precaches 16 assets → `skipWaiting()` → activate wipes old `ft-shell-*` → `clients.claim()` → `controllerchange` → **every open tab hard-reloads without warning** (`pwa.js:29`).

**⚠** `npm run deploy` / `firebase deploy` skip **both** CI steps — shipping no `firebase-config.js` (blank production) and an unstamped SW whose activate-cleanup deletes every real timestamped cache. **Deploy only by pushing to `main`.**
**⚠** No update toast exists despite `README.md:150` and `sw.js:2` claiming one.
**⚠** Timestamp busting means a README-only commit re-downloads the full shell including `model.json` (3.3 MB) for every user.

---

## W10 — Offline

| Layer | Owns |
|---|---|
| SW Cache Storage `ft-shell-*` | Static shell |
| Firestore IndexedDB | User data + write queue |

Deliberately separated — `sw.js:36-46` bypasses all Firebase hosts.

**⚠** `firebase-config.js` is **not precached** — it reaches cache only via SWR. Eviction kills the app offline.
**⚠** `/styles.css`, `/auth.js`, `/category-setup.js` are precached under bare keys but always requested with `?v=`, so the precached copies are **never served** — a cold offline first run has no CSS.
**⚠** Plotly and Google Fonts are bypassed, so Analytics offline rejects with no handling.
**⚠** Offline detection uses `navigator.onLine`, which reports `true` on a captive portal — the user sees "✓ Added!" for a write that will sit queued.
