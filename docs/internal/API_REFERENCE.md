# API Reference — Firestore Data Contract

**There are no HTTP endpoints.** This project has no server, no cloud functions and no REST or GraphQL surface. The browser uses the Firestore SDK directly.

So the conventional contents of an API reference do not apply, and inventing them would be misleading:

| Conventional concern | Status here |
|---|---|
| HTTP methods, URL structure, status codes | **N/A** — SDK calls, not HTTP requests |
| API versioning | **N/A** — no wire contract to version |
| Rate limiting | **Not implemented.** Firestore quotas apply; App Check is not enabled (SEC-6, owner action) |
| Pagination / filtering / sorting | **Client-side only** — see §Query patterns |
| Authentication | Firebase Auth ID token, attached by the SDK |
| Authorization | `firestore.rules` — the only trust boundary |
| Request validation | `firestore.rules` + `public/domain.js` — see §Write contract |

The equivalent of an endpoint contract is: **the document tree, the field constraints enforced by the rules, and the query patterns the client issues.** That is what this document specifies.

---

## Collections

```
users/{uid}
├── meta/{doc}                                  # meta/accounts
└── accounts/{accountId}
    ├── categories/data                         # single fixed-ID doc
    ├── settings/general                        # single fixed-ID doc
    ├── transactions/{txId}
    └── pending/{pendingId}
```

`{accountId}`, `{txId}` and `{pendingId}` are Firestore auto-IDs. `categories` and `settings` are collections holding exactly one document each — that shape exists so rules v2 (whose `match` is not recursive) can address them.

Every path is gated on `isOwner(userId)`. There is no cross-user read or write path, no `{document=**}` wildcard, and the `users/{uid}` document itself is not writable.

---

## Write contract

Enforced by `firestore.rules` (authoritative) and mirrored by `public/domain.js` (client-side UX affordance). `test/domain.test.mjs` fails the build if the two drift.

### `transactions/{txId}`

| Field | Type | Constraint |
|---|---|---|
| `type` | string | **must be** `'income'` or `'expense'` |
| `category` | string | 1–64 chars |
| `amount` | number | 0.01 ≤ n ≤ 1e12 |
| `description` | string | ≤ 500 chars, may be empty |
| `selectedDate` | timestamp | required |
| `createdAt` | timestamp | create paths |
| `updatedAt` | timestamp | edit paths |

Unknown fields are **rejected** (`hasOnly`). Accepted writers: manual add, NLP "Log all", CSV import, both edit paths (merge), and the undo restore (full `setDoc`).

### `pending/{pendingId}`
`name` string 1–100 · `amount` number in range · `createdAt` timestamp. Unknown fields rejected.

### `categories/data`
`income` and `expense` are lists, each ≤ 100 entries. Entry *shape* (`{name, color, budget}`) cannot be validated in rules — rules cannot iterate a list — so it is enforced client-side by `domain.js` and defensively at render by `safeColor()`/`esc()`. This is a known and deliberate limitation, recorded in `SECURITY_AUDIT.md`.

### `settings/general`
`startingBalance` number, −1e12 … 1e12. Unlike a transaction amount it **may be zero or negative** (an overdrawn opening balance is legitimate), which is why it uses `parseAmount` rather than `validateAmount`.

### `accounts/{accountId}`
`name` string 1–64 · `createdAt` timestamp · `isDefault` bool (optional, legacy — written by setup, never read).

### `meta/accounts`
`migrated` · `mainAccountId` · `migratedAt`. Retained for documents that already exist; `migrateLegacyData()` was deleted (DATA-2) and only `category-setup.js` still writes here.

---

## Query patterns

The client issues exactly **three** queries. All are single-field ordered reads, which Firestore indexes automatically.

| Query | Where | Index |
|---|---|---|
| `transactions` ordered by `selectedDate desc` | `listenTransactions` | automatic single-field |
| `pending` ordered by `createdAt desc` | `listenPending` | automatic single-field |
| `accounts` unordered | `listenAccounts` | none needed |

**No composite indexes are required, and none should be added.** There is no `where()` clause anywhere in the codebase and no multi-field ordering. Adding index definitions speculatively would be the indiscriminate indexing that costs write throughput for no read benefit.

### Filtering, sorting and search are entirely client-side

*(Phase 4 added a date-range filter to this same in-memory chain — it filters on local Y-M-D keys so a timezone offset cannot drop a transaction the user can see. It issues no new query.)*

`renderAllTxList` downloads the full transaction collection via the live listener, then filters in memory by search text, category and type. There is **no server-side pagination**.

This is a deliberate consequence of the offline-first design — the whole dataset must be local for the app to work offline — but it has a real scaling limit: cost and memory grow with total document count, not with what is displayed. The audit measured the JS side as sub-millisecond at realistic volumes; the binding constraint is DOM nodes and listener count (`PERF-7`), not query time. Revisit only if a user's history makes the initial sync slow.

---

## Transaction boundaries and atomicity

| Operation | Atomicity |
|---|---|
| Single add / edit / delete | Atomic (single document write) |
| CSV import | **Batched in 500s, NOT atomic across batches.** A failure mid-import leaves earlier batches committed. The UI now reports partial failure and refuses to auto-close (DATA-6). |
| Account delete | **Not transactional.** Cascades `transactions`, `pending`, `categories`, `settings` in 500-doc batches, then deletes the account doc. A failure between batches leaves a partially emptied but live account. |
| Undo delete | Deferred 4 s, with the document ref captured synchronously (DATA-4) and flushed on `beforeunload`/sign-out (DATA-5). |

Firestore `runTransaction` is **not** used anywhere. For the single-user-per-subtree model this is acceptable: there is no cross-document invariant that two concurrent writers could violate. The one real concurrency hazard — two account switches racing — is handled by a re-entrancy flag rather than a transaction (LEAK-2).

**Retries:** none are automatic. This is deliberate. CSV import and transaction creation are not idempotent (each write generates a fresh auto-ID), so an automatic retry would duplicate rows. The SDK's own offline queue handles transient connectivity; application-level retry is left to the user.

---

## Rules as migration

Firestore is schemaless, so these rules **are** the schema. Two consequences:

1. **Deploying stricter rules does not migrate or delete anything.** Pre-existing documents that violate the new constraints stay readable and deletable. They can no longer be re-written unchanged — an edit that preserves a bad field will now be rejected.
2. **There is no rollback migration to write.** Reverting the rules file restores the previous behaviour exactly.

**Known compatibility risk:** any document written before 2026-12-20 that carries a field outside the `hasOnly` list, or an `amount` stored as a string, will now fail on *update*. Reads and deletes are unaffected, so no data becomes inaccessible. The app has only ever written the listed fields, so this should affect nothing — but it has **not been verified against the production dataset**, and the rules themselves have not been executed (see below).

**Before deploying these rules**, run them against the emulator with a copy of real data:

```bash
firebase emulators:start --only firestore     # emulators block now in firebase.json
```

> **Limitation, stated plainly:** the rules in this repository have **not been executed**. The Firestore emulator jar could not be downloaded in the environment where they were written, and the Firebase CLI offers no offline rules validator. What *is* verified is static: the limits match `domain.js`, every writable collection constrains its key set, no rule grants unconditional access, and no recursive wildcard exists. **Semantic validation is outstanding and must happen before deploy.**
