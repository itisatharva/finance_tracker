# Database Architecture

Firestore (Native mode), project `itisatharva-ft`. Accessed exclusively through globals (`window.db`, `window.collection`, `window.doc`, …) published by the CI-generated `public/firebase-config.js`.

Offline persistence is configured as `persistentLocalCache({ tabManager: persistentMultipleTabManager() })` — note this configuration lives **only** in `.github/workflows/firebase-deploy.yml:74-78`, not in any tracked source file.

---

## Document tree

```
users/{uid}
├── meta/{doc}
│   └── meta/accounts                   migration marker
│
├── accounts/{accountId}                auto-generated ID
│   ├── categories/data                 single fixed-ID doc
│   ├── settings/general                single fixed-ID doc
│   ├── transactions/{txId}
│   └── pending/{pendingId}
│
└── ── LEGACY (read-only after migration) ──
    ├── settings/categories
    ├── settings/general
    ├── transactions/{txId}
    └── pending/{pendingId}
```

Path helpers are centralised at `public/app.js:38-45`. **All of them resolve `activeAccountId` at call time** — see Risk D below.

`categories` and `settings` are collections containing exactly one document each (`data`, `general`). This shape exists so Firestore security rules can match them as subcollections; rules v2 `match` is not recursive, so the nesting in `firestore.rules` is both correct and necessary.

---

## Document shapes

### `transactions/{txId}`

| Field | Type | Notes |
|---|---|---|
| `type` | `'income' \| 'expense'` | |
| `category` | string | the category **name**, not an ID — renaming a category orphans historical rows |
| `amount` | number | `parseFloat` |
| `description` | string | `''` when empty |
| `selectedDate` | Timestamp | manual/NLP: local midnight. CSV import: local **noon** (`app.js:1189`) to dodge a TZ shift |
| `createdAt` | serverTimestamp | create paths only |
| `updatedAt` | serverTimestamp | edit paths only (`app.js:3026`, `:3097`), written with `{merge:true}` |
| `migratedAt` | serverTimestamp | migration copies only (`app.js:4528`) |

Write entry points: manual add `app.js:2418`; NLP "Log All" — **two duplicated implementations** at `app.js:2062` and `app.js:2207`; CSV batch import `app.js:1131`; detail-sheet edit `app.js:3023`; edit-modal save `app.js:3094`; undo-restore `app.js:2897`.

`hasPendingWrites` is spread onto the in-memory object (`app.js:1595`) but never persisted.

### `pending/{pendingId}`
`name` (string), `amount` (number), `createdAt` (serverTimestamp). Created at `app.js:3586`, deleted at `app.js:3647`. Ordered `createdAt desc`.

### `categories/data`
`income[]` and `expense[]`, each an array of `{name, color, budget}` where `budget` is `number|null`. Plus `updatedAt`, and — depending on creator — `createdAt`, `migratedAt`, `setupCompleted`.

Legacy entries may be **plain strings** instead of objects; `catName()`/`catColor()` (`app.js:931-932`) tolerate both, defaulting a string entry's colour to `#999`.

### `settings/general`
`startingBalance` (number), `updatedAt`. Written only by the settings drawer's Save Balance button (`app.js:753`). **`_createAccount` never creates this document**, so a new account reads a missing doc and falls back to `startingBalance = 0`.

### `accounts/{accountId}`
`name` (string), `createdAt` (serverTimestamp), and inconsistently `isDefault: true` — written by `migrateLegacyData` (`app.js:4501`) and `category-setup.js:394`, but **not** by `_createAccount` (`app.js:4635`). The field is never read anywhere.

### `meta/accounts`
`{migrated: true}` plus optionally `mainAccountId` and `migratedAt`. **Only `migrated` is ever read** (`app.js:4483`); `mainAccountId` is written in three places and consumed nowhere.

---

## Multi-account system

`initAccounts()` (`app.js:4549`) runs once per auth session: awaits migration → fetches accounts → picks the active one from `localStorage['activeAccountId_' + uid]` if it still exists, else `accounts[0]` → prompts to create one if none exist → persists the choice → starts `listenAccounts()`.

**`activeAccountId` is device-local only.** Nothing is stored in Firestore, so the active account does not follow the user across devices; a second device silently falls back to `accounts[0]`, ordered by document ID rather than creation time.

`switchAccount(id)` (`app.js:4643`) fades the container, sleeps 180 ms, tears down the transaction and pending listeners, resets all state and caches, swaps `activeAccountId`, monkey-patches `window._checkAllDataLoaded` to fade back in, then reloads categories, settings and both listeners.

---

## Legacy migration — REMOVED

`migrateLegacyData()` and the three legacy rules blocks were **deleted on 2026-12-19** (owner decision D2; ROADMAP DATA-2). The function was not crash-safe — it wrote its completion marker last, so an interruption produced a duplicate "Main Account" with duplicated data on the next session.

Any legacy documents still present under `users/{uid}/{transactions,settings,pending}` are now **unreachable by both the app and the rules**. They are inert, not deleted.

---

## Security rules

> **Rewritten 2026-12-20 (Phase 3, SEC-7).** The rules now validate type, enum, range, length and the permitted key set on every collection, with limits mirrored from `public/domain.js` and a test that fails the build on drift. Full field contract: **[API_REFERENCE.md](API_REFERENCE.md)**.
>
> ⚠ **The rules have not been executed.** The Firestore emulator jar could not be downloaded in this environment and the CLI has no offline validator. Validation is static only. **Run them against the emulator before deploying.**

`firestore.rules`, one ownership helper:

```
function isOwner(userId) { return request.auth != null && request.auth.uid == userId; }
```

**Path coverage is complete** — every path the code touches has a matching rule, there is no `{document=**}` wildcard, and cross-user access is impossible because `{userId}` is bound from the path. Per-user isolation is sound.

All three previously-recorded gaps are now closed:

1. ~~Legacy paths writable~~ — **removed entirely** with the migration (DATA-2).
2. ~~Migration marker writable forever~~ — now key-constrained; the re-migration path no longer exists.
3. ~~No schema, type or size validation~~ — **fixed**. Every write is constrained by type, enum, numeric range, string length and `hasOnly`.

**Remaining limitation, by design:** rules cannot iterate a list, so the *entries* inside `categories.income` / `categories.expense` cannot be deeply validated. Array size is bounded (≤100); entry shape is enforced client-side by `domain.js` and defensively at render by `safeColor()`/`esc()`.

---

## Known data-integrity risks

Ordered by severity. Each is reproducible from the cited code.

**A — ✅ FIXED 2026-12-19. Account delete orphaned categories and settings.** `_deleteAccount` cascades only `['transactions', 'pending']` (`app.js:4881`). Firestore does not delete subcollections with their parent, so `categories/data` and `settings/general` survive forever under a deleted parent, unreachable from the UI. The confirmation dialog explicitly promises categories are deleted (`app.js:4869`) — that promise is false. *Fix: add `'categories'` and `'settings'` to `subColNames`.*

**B — ✅ RESOLVED 2026-12-19 by deleting the migration (D2). Was: migration not crash-safe.** The marker is written last (`app.js:4542`), after every copy. Any interruption after the account is created (`:4498`) leaves no marker, so the next session creates a **second** auto-ID "Main Account" and re-copies everything. The user sees two identically-named accounts with overlapping data and no way to distinguish them. Within a single account the copy *is* idempotent (legacy IDs are preserved), but since the account ID is regenerated each run, that protection never applies. *Fix: write a pre-flight marker before copying, or derive the account ID deterministically.*

**C — ✅ FIXED 2026-12-19. `_once` now ignores an empty cached snapshot (and always unsubscribes).** `_once` (`app.js:47-51`) resolves on the first snapshot. `metadata.fromCache` is **never read anywhere in the codebase**. If the first snapshot for the legacy collections is served from an empty local cache, `hasLegacy` is false, `{migrated:true}` is written (`app.js:4492`), and the user's legacy data becomes permanently unreachable.

**D — ✅ FIXED 2026-12-19. Refs are captured synchronously at schedule time.** Affects the 4-second undo hard-delete (`app.js:2871`), the stale-undo flush (`:2852`), the undo restore (`:2897`), and every per-batch `txCol()` in CSV import (`:1133`). Switching accounts inside the undo window makes `deleteDoc` target a non-existent document — a silent no-op, so the transaction survives with no error. `closeCatsModal` demonstrates the correct pattern by snapshotting `catDocRef()` synchronously (`app.js:1048`); that fix was applied only there.

**E — ✅ FIXED 2026-12-19. `_flushPendingDelete()` runs on `beforeunload` and on sign-out.** Nothing is written to Firestore during the 4 seconds; the row is hidden by client-side filtering. Reload, navigation, or sign-out cancels the delete silently while the UI has already shown it removed. The sign-out handler hides the snackbar (`app.js:593`) without clearing `_undoTimer`, so confirming sign-out within 4 seconds of a delete guarantees the transaction is *not* deleted.

**F — Undo restore clobbers concurrent edits.** `_undoDelete` restores with a non-merging `setDoc` (`app.js:2897`), overwriting any edit made from another device during the window.

**G — ✅ FIXED 2026-12-19. Was: CSV import reported success when batches failed.** The error box is populated (`app.js:1152`) and then `previewList` and the button are unconditionally set to green "✓ Done!" (`:1156`), with the modal auto-closing 1.8 s later. A failed batch loses 500 rows with no retry and no visible error.

**H — Three divergent default-category sets.** `loadCategories`'s inline fallback (`app.js:859`, uses `Other`, no `budget` field, and *persists itself*), `DEFAULT_CATEGORIES` (`app.js:4459`, uses `Other Expenses`/`Other Income`), and `category-setup.js:3-23`. Which set an account receives depends on which code path created it.

**I — CSV import performs no category validation.** `category` is accepted as any string with no check against `categories/data`, and `type` is never cross-checked against the category's real type (`app.js:1134`). Such rows render but are mis-grouped in analytics. The amount regex also strips a leading `-`, so `-500` imports as `+500`.

**J — ✅ FIXED 2026-12-19. Re-entrancy flag + one-shot callback replaces the monkey-patch chain.** The `id === activeAccountId` check (`app.js:4643`) precedes an `await sleep(180)`, and `listenAccounts` fires `switchAccount` un-awaited (`:4603`). Two switches inside that window both proceed, resolving `loadCategories`/`loadSettings` into shared globals in arbitrary order. Worse, the `window._checkAllDataLoaded` monkey-patch (`:4675`) is unwound only on the success path, so an interrupted switch leaves a permanently growing wrapper chain. *Fix: a `_switching` boolean.*

**K — OPEN. Sign-out leaks the transaction and pending listeners.** `app.js:601-607` never calls `_unsubTransactions`/`_unsubPending`; between `signOut()` resolving and the navigation they remain attached to a now-unauthenticated path.
