# Change History

Chronological record of significant architectural and functional changes, reconstructed from git history (425 commits, `main` only).

**Repository timeline:** 2026-02-07 → 2026-05-03. No activity since 2026-05-03.

**Commit cadence:** Feb 145 · Mar 256 · Apr 22 · May 2

> Maintenance note: append new entries at the top of the Milestones table as work lands. Record *why*, not just *what*. Do not log routine edits — only changes that alter architecture, data shape, APIs, auth, deployment, or security posture.

---

## Milestones

| Date | Commit | Change | Why it matters |
|---|---|---|---|
| 2026-12-20 | `db33974` | **Dashboard rehaul — dashboard-design rules — DEPLOYED** | Applied the `dashboard-design` skill's rules (its house style deliberately overridden by this project's own system, as the skill directs). Four rules were being broken. **Quiet**: all four KPI figures were coloured regardless of health, so nothing was salient — figures go to ink, colour moves to the delta, Pending keeps its hue because unsettled money needs action. **Context**: added a delta vs the *same elapsed days* last month, avoiding the partial-vs-complete-period trap, with lower-is-better flipping (expenses down = green) and ▲/▼ so colour never carries meaning alone. **Wordless**: the sentence under Pending Amounts became a tooltip. **Goal beside the number**: budgets now show what is left, and over-budget is an `OVER` chip on the row. Surfaced a bug in my own rule: the bar fill is written inline from the category colour, so the over-budget override silently lost — it only looked right because the first budgeted category was red. Tests 98 → 108. **Deployed and verified live**: CI stamped `CACHE_VERSION=20261220081826`, `theme.css` carries the QUIET block, delta and `OVER` chip rules, `app.js` carries the elapsed-days baseline and lower-is-better flip, and a clean-profile boot shows no exception. |
| 2026-12-20 | `ef6a911` | **UI overhaul — Visual System v2 — DEPLOYED** | New `public/theme.css`: Swiss-minimal reskin layered over `styles.css`. Flat hairline surfaces replace stacked shadows, chrome goes monochrome with colour reserved for money, lists become rules instead of cards, and every figure gets tabular numerals. Direction from the `ui-ux-pro-max` skill; its font pairing (Caveat/Quicksand), trust-blue palette and landing-page pattern were **rejected** as mismatched for a ledger. Delivered as a layer, not a markup rewrite, because `app.js` queries 226 IDs and 88 classes — the same implicit-contract shape that blanked production earlier the same day. Mobile reworked to a 2-up stat grid after measuring each card at ~320px tall at 375px, which pushed all content below the fold. Verified in a real browser at 375/768/1280 in both themes; contrast computed, not assumed — light `--text-3` was caught at 4.24:1 and corrected. Tests 89 → 98. **Deployed and verified live**: `theme.css` serves 200 and carries the new system, CI stamped `CACHE_VERSION=20261220051234`, `firebaseReady` present in the deployed config, and a clean-profile boot shows no exception. Pre-flight this time included booting `public/` against the REAL generated config — the check whose absence blanked production earlier the same day. |
| 2026-12-20 | `922b3f9` | **HOTFIX — production was blank** | Extracting the config generator from the YAML heredoc dropped `window.firebaseReady = Promise.resolve()`. `app.js:166` gates its whole boot on `window.firebaseReady.then(...)`, so it threw TypeError, `body.auth-pending` was never removed, and the page went blank once the 6s loader faded (black, because of the dark theme). **Everything else passed**: syntax was valid, 84 tests green, the file served 200, and landing.html rendered — it never reads that global. The visual-QA harness had stubbed its own `firebaseReady`, so it *masked* the bug instead of exposing it. Root cause was the ~20-symbol implicit contract between `app.js` and a generated file, documented in Phase 0 and never enforced. `test/config.test.mjs` now extracts every `window.*` the app reads but does not assign, ignores guarded reads, and asserts the generator emits each one; it also pins the AUTH-1 hardening. Verified on a clean browser profile against live before closing. |
| 2026-12-20 | `5c6539c` | **DEPLOYED to production** (live channel) | 42 files, +5792/-484. Verified live: all four new modules serve 200, CI stamped `CACHE_VERSION=20261220041121`, `firebase-config.js` generated from secrets, the AUTH-1 `authStateReady` fix is present in the deployed gate, and the SW precache includes the new scripts. Landing page renders with no console errors. **`firestore.rules` was deliberately NOT deployed** — CI runs `action-hosting-deploy`, which ships hosting only, and the hardened rules have never been executed against the emulator. Production therefore still runs the permissive ownership-only rules; client-side validation is active but not enforced server-side. Caught pre-deploy: the four new scripts were missing from the SW precache, which would have broken every cold offline load. A lint rule now guards it. |
| 2026-12-20 | — | **Phase 5b — real visual QA** (source modified) | Brave (Chromium) driven headless over CDP with **zero added dependencies** (Node 22's built-in WebSocket), plus a `/tmp` harness stubbing only `firebase-config.js`. Found three defects static analysis could not: (1) **the Phase 4 overlay controller never fired** — it watched the panel while `.open` flips on the backdrop, so focus trap/restore/Escape were dead for every sheet while the lint rule confirmed the controller "existed"; (2) a **3+1 orphan stat card** between 641–768px from `auto-fit minmax(200px,1fr)`; (3) a harness-only false alarm, correctly dismissed rather than "fixed". Verified: sheets stay sheets at 700px, nav-over-sheet is the intentional FAB-as-close, contrast reads correctly in both themes, toasts and inline field errors render, zero overflow at 375–1280px. |
| 2026-12-20 | — | **Phase 5 — design system & UI consistency** (source modified) | Built a three-layer token system (DESIGN_SYSTEM.md): nine-step type scale, 4px spacing scale, and the semantic role tokens (`--scrim`, `--card-border`, `--sheet-shadow`, `--border-interactive`) whose absence was the root cause of ~11 of the 18 dark-mode overrides. Removed **17 `#0FA974`/`rgba(15,169,116)` palette fossils** — the landing page's green, left beside `--green` by an unfinished migration, so a pill's fill and text were different greens. **Unified the mobile/desktop breakpoint at 768/769**: sheets previously flipped at 599/600 while navigation flipped at 768/769, so the entire 600–768px band rendered a desktop modal *underneath* the mobile bottom nav. Replaced **all 17 `alert()` calls** with a toast + inline field errors carrying `aria-invalid`/`aria-describedby` — five of them were form validation that never said which field was wrong. False empty states at load replaced with `aria-busy` skeletons. One card-elevation strategy across eight surfaces. Tests 65 → 84. **No screen was visually inspected** — no browser automation exists here; UI_UX_AUDIT.md § Outstanding lists what needs a human. |
| 2026-12-20 | — | **Phase 4 — frontend functionality & accessibility** (source modified) | Closed the keyboard-access gap that made the app unusable without a mouse: a global `:focus-visible` ring (there were zero such rules), `role`/`tabindex`/keydown on transaction and account rows, and `wireRoleButtons()` for the three stat cards that were announced as buttons but ignored Enter. `visibility:hidden` removed ~60 phantom tab stops from closed overlays. One shared **overlay controller** adds Escape, focus trap and focus restore to all 13 overlays by observing the class changes existing code already makes — chosen over refactoring twelve call sites so the tuned sheet animations were untouched. All six text tokens now clear WCAG AA (`--green` was 1.99:1 on every income amount). `prefers-reduced-motion` honoured. The **date-range filter — rendered with zero handlers since it was written — is now wired** rather than deleted. Real error states replace the silent `catch` blocks; both live listeners gained error callbacks they never had. Platform fixes: `viewport-fit=cover` (7 safe-area rules were inert), 16px touch inputs, `--bg-hover` (referenced but never declared), `.btn-sm` no longer masking `.btn-primary`. Lint gained six a11y invariants plus an undefined-token check. |
| 2026-12-20 | — | **Phase 3 — backend & data engineering** (source modified) | Closed RC-8 (no shared schema) and SEC-7. `firestore.rules` rewritten from ownership-only to full type/enum/range/length/`hasOnly` validation — the only trust boundary now actually validates. New `public/domain.js` is the single source of business rules, mirrored into the rules with a sync test that fails the build on drift. `DATA-8` collapsed three divergent default-category sets (62 lines). `parseCSV` gained real date (IV-2), amount (IV-1) and category-existence (DATA-7) validation plus per-row error reasons instead of silent `continue`. New `public/log.js` gives structured logging with secret redaction, replacing ~20 bare `console.*` calls (`app.js` now has zero). Tests 24 → 65. **Rules are statically checked but NOT executed** — emulator unavailable; must be validated before deploy. |
| 2026-12-19 | — | **Phase 2 — critical fixes** (source modified) | 19 items fixed. Highlights: the auth gate was extracted from YAML into `scripts/gen-firebase-config.mjs` and hardened with `authStateReady()` (AUTH-1/DEV-1, closing RC-1); all 7 XSS sinks escaped via a new shared `public/safe.js`; CSV export formula injection fixed; the legacy migration and its rules blocks deleted per owner decision; `npm run deploy` replaced with a guard that explains why manual deploys break production. First test suite in the project's history: `npm run verify` = lint + 24 tests, wired into CI. **One self-inflicted regression caught by those tests**: quoting every CSV field broke import until `splitCsvLine()` was added. |
| 2026-12-19 | — | **Phase 1 technical audit** (no source changed) | Produced `REMEDIATION_ROADMAP.md`. Audited the areas Phase 0 had not: UI/UX, accessibility, measured performance, browser compatibility. Three findings materially changed the picture: (1) the app is **unusable by keyboard** — 0 focus-visible rules, transaction rows are non-focusable `<div>`s; (2) `--green` at **1.99:1** contrast is the colour of every income amount, under half the AA floor; (3) `index.html:28` makes Plotly **96% of render-blocking bytes** while rendering the existing lazy loader dead. Also disproved a hypothesis: `predict()`'s 145k-iteration loop costs ~70 µs — NLP cost is payload, not arithmetic. |
| 2026-12-19 | — | **Phase 0 discovery baseline** (no source changed) | Established `CLAUDE.md` + 9 supporting docs. Verified the CI config generator runs standalone (making the DEV-1 fix viable) and confirmed empirically that `authStateReady` is absent from the deployed auth gate. |
| 2026-05-03 | `b77ae49` | Logout race fix, app side | Added `authStateReady()` await plus an `ft_uid` localStorage breadcrumb in `app.js:150-173`, so a slow session restore is no longer mistaken for a sign-out. |
| 2026-05-02 | `345b047` | Logout race fix, landing side | `landing.html:836-859` now awaits `firebaseReady`, fast-paths on `auth.currentUser`, and unsubscribes after the first emission. |
| 2026-04-02/03 | `802cd4c`, `78fdef7` | Chart overhaul; setup assigns colours to new categories | Final substantive feature work. |
| 2026-03-31 | `c926d00` | Dynamic chart legends | |
| 2026-03-27 | `cd1b940`, `86636dd`, `87f6575` | PWA completion — full icon set, install button | Made the app installable; introduced the maskable icon matrix in `manifest.json`. |
| 2026-03-23 | `c272d2d`, `e709f39` | Running balance shown after each transaction | Introduced `computeRunningBalances()` and its cache (`_runBalCache`). |
| 2026-03-19 | `4dfcf02` | AI category suggestion | Low-confidence NLP predictions now surface a "New Category Detected" prompt instead of misfiling. |
| 2026-03-19 | `b0a6489` | NLP explicit date parsing | Parses "16th feb", "march 5", "5/3". |
| 2026-03-19 | `0b7e939`…`ce0fa21` (8 commits) | Category colour selector revamp | |
| 2026-03-18 | `1b0d14b` | NLP model retrained | |
| 2026-03-16 | `b62390b` | **Multi-bank account system with migration** | The largest architectural change in the project. Moved all data from `users/{uid}/…` to `users/{uid}/accounts/{accountId}/…`, added `migrateLegacyData()` and the `meta/accounts` marker. Legacy paths are still present in `firestore.rules` for the one-time read. |
| 2026-03-16 | `f4e519a` | NLP retrained on personal data | Commit message is the sole origin of the README's "97% accuracy" claim; no measurement artifact is committed. |
| 2026-03-15 | `b82100e`, `de6e29a` | **AI smart transaction entry with local NLP model** | Introduced `nlp.js` + `model.json` — on-device inference, no server calls. |
| 2026-03-14 | `c25a7dc`, `690eb8c` | Skeleton loader, undo snackbar, swipe-to-delete | Introduced the 4-second deferred-delete window (`_undoTimer`). |
| 2026-03-14 | `5912d62` | Forgot-password and change-password flows | Added reauthentication before password change. |
| 2026-03-13 | `00ea8f8` | Top spending card, per-category budgets with progress bars | |
| 2026-03-12 | `68e8fee` | README rewritten to match the real feature set | |
| 2026-03-08 | `a2dc821` | Profile panel with avatar, name edit, account stats | |
| 2026-02-12 | `e1bd486` | "Rebuild" | Large unscoped rewrite. |
| 2026-02-08 | `b3aaade`, `24ace5b`, `389e80b` | Protected-route access control; first signOut race fixes | The sign-out race was identified here and recurred until May. |
| 2026-02-08 | `0817ebb` | Credentials moved to environment variables | Settled the config-handling question (see below). |
| 2026-02-07 | `570c21e` | Initial commit | |

---

## Architecture Decisions

### AD-1 — Firebase config: committed, then reverted to CI generation (2026-02-07 → 02-08)

On day one the project reversed itself three times on how to handle `firebase-config.js`:

1. `ade765e` — removed it from `.gitignore`, reasoning "API keys are public"
2. `737ddc2` — moved it to GitHub Secrets
3. `30e79f8` — reverted, committed the file directly, same "API keys are public" reasoning
4. `0817ebb` (next day) — moved it back to environment variables for good

**Current state (updated 2026-12-19, Phase 2):** `public/firebase-config.js` is gitignored and generated by the committed `scripts/gen-firebase-config.mjs`, which both CI and local dev call. The Python heredoc was removed; the workflow went from 171 to 52 lines.

**Assessment:** the "API keys are public" reasoning was technically correct — a Firebase web `apiKey` is a project identifier, not a secret, and it ships to every browser regardless. CI generation buys no real security; it keeps project identifiers out of the repo. The *cost* — ~100 lines of auth routing hidden in a YAML string, unreviewable and unrunnable locally — was paid for ten months and was the root of RC-1. Phase 2 removed it: the generator is now a committed script, and `npm run dev` works on a fresh clone.

**Consequence to be aware of:** because the file was committed in step 3, the config values are present in git history.

### AD-2 — Multi-account migration left legacy paths in place (2026-03-16)

`b62390b` restructured Firestore from single-account to `users/{uid}/accounts/{accountId}/…`. Rather than a hard cutover, `migrateLegacyData()` reads the old paths once and writes a `meta/accounts` marker. The legacy rules blocks in `firestore.rules:44-56` are deliberately retained and documented in-file as migration-only.

**Resolved 2026-12-19 (owner decision D2):** no user requires the legacy read path. `migrateLegacyData()` (71 lines) and the three legacy blocks in `firestore.rules` (15 lines) were both deleted. This also closed the "legacy paths writable" security gap for free.

### AD-3 — Zero frontend dependencies, no build step

`package.json` declares empty `dependencies` and `devDependencies`; `build` is a no-op echo. Firebase SDK (10.8.0) and Plotly (2.27.0) load from CDNs at runtime.

**Benefit:** small, auditable, no toolchain rot.
**Cost:** no bundling, no tree-shaking, no SRI on CDN scripts, and cache-busting by hand-edited `?v=` strings that are already inconsistent across pages. *(Phase 2 added `npm run verify` — a lint suite plus 24 unit tests — so "no linting" no longer applies.)*

### AD-4 — Service-worker-only caching strategy

`firebase.json` sets `no-cache, no-store, must-revalidate` on all HTML/JS/CSS, delegating caching entirely to the service worker, whose cache name is stamped with a build timestamp by a `sed` step in CI.

**Benefit:** deploys are never served stale from the HTTP layer.
**Cost:** every cold load that misses the SW cache is a full network fetch.

---

## Recurring Themes

Worth knowing before touching these areas:

- **The sign-out / session-restore race** was fixed at least four times (`24ace5b`, `389e80b`, `345b047`, `b77ae49`) across three months. The root cause — treating the first `onAuthStateChanged(null)` as authoritative — was addressed in `app.js` and `landing.html` but **not** in the CI-generated `firebase-config.js` gate, which still carries an unguarded 5-second timeout. See `AUTHENTICATION.md`.
- **Add-transaction drawer jitter** absorbed ~10 commits (`0da8653`, `40d776b`, `ba479f7`, `3aab12a`, `d734821`, `d99690b`, `2bdd1e4`). The resolution was to split state changes across animation frames; `app.js:1641-1660` carries an in-code explanation of the cause. Do not collapse those frames back together.
- **Duplicate commit messages** appear throughout (`345b047`/`b77ae49`, three "Jitter fix", six "Category Setup Color Selector Revamp"). History is best read by diff, not by message.
