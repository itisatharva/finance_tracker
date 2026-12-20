# Architecture

Vanilla JS, no framework, no bundler, no build step. Four HTML entry points load ES-module scripts directly. The Firebase v9 modular SDK is imported inside the CI-generated `firebase-config.js` and re-exported onto `window` (~25 globals) so the other scripts can be plain modules without imports.

---

## System shape

```
Browser (PWA)
├── Service worker (sw.js) ──── static shell cache: ft-shell-<build-ts>
├── Firestore SDK ───────────── IndexedDB: user data + offline write queue
├── NLP engine (nlp.js + model.json, 3.2 MB) ── fully on-device
└── Plotly (CDN) ───────────── charts
          │
          ▼
Firebase Hosting (itisatharva-ft) + Firestore + Firebase Auth
          ▲
GitHub Actions ── generates firebase-config.js, stamps sw.js, deploys
```

There is **no backend and no server-side code**. Firestore security rules are the only trust boundary.

---

## Pages

| File | Role |
|---|---|
| `landing.html` (875 L) | Marketing page. Fully self-contained — no `styles.css` link, ~560 lines of inline `<style>`. |
| `login.html` (185 L) | Sign-in/sign-up with a CSS flip-card. Logic in `auth.js`. |
| `category-setup.html` + `.js` | One-shot onboarding. Entirely separate from `app.js`, with its **own duplicate** colour picker, defaults, and list renderer. |
| `index.html` (1073 L) | The entire app — three views plus ~12 overlays in one document. |
| `404.html` | Stock Firebase CLI scaffold. Precached but never customised. |

Script order in `index.html`: `safe.js` → `domain.js` → `log.js` → `nlp.js` (all classic, so they execute before the deferred modules) → `theme.js` → `firebase-config.js` → `app.js`.

**Shared modules** (added Phase 2–3, all classic scripts so both `app.js` and `category-setup.js` can use them):

| File | Responsibility |
|---|---|
| `safe.js` | `esc` / `escAttr` / `csvCell` / `safeColor` — context-correct escaping |
| `domain.js` | business rules: `LIMITS`, validators, `DEFAULT_CATEGORIES`. Mirrored into `firestore.rules` |
| `log.js` | structured logging, secret redaction, `Log.op()` for named async failures |

These exist because `app.js` is a module and `category-setup.js` could not reach anything defined inside it — which is why onboarding shipped unescaped (SEC-4) and with its own divergent copy of the defaults (DATA-8).

---

## Routing

`window.showView(v)` (`app.js:768-816`) toggles `.hidden` on `#viewDashboard`, `#viewAnalytics`, `#viewTransactions`, force-closes every overlay, and re-applies nav `.active` state.

**There is no URL or hash routing and no history integration.** `pwa.js:546-582` compensates with a back-button trap: it pushes a sentinel history entry and re-arms it on every `popstate`, so Back is effectively disabled inside the app shell.

Analytics sub-routing uses `PERIODS = ['daily','monthly','yearly','cashflow']` (`app.js:818`) and derives DOM ids by string concatenation (`'period' + cap(id)`), so there is no static link between the constant and the markup. `refreshCurrentPeriod()` (`app.js:833`) is a hardcoded if-chain that does **not** iterate `PERIODS` — adding a period requires editing two places.

---

## Render pipeline

### RAF batching

`_scheduleRender()` (`app.js:1560`) coalesces bursts into one frame. It is called from exactly one place — the transactions `onSnapshot` (`app.js:1620`) — and exists to merge the pending-write snapshot and the server-confirmed snapshot into a single render.

### Version-stamped caches

`_txVersion` is bumped in exactly two places: the transactions snapshot (`app.js:1600`) and `switchAccount` (`:4659`). It keys:
- `txSorted(list)` (`:2467`) — caches only when `list === transactions` (identity check).
- `computeRunningBalances()` (`:2529`) — `Map<txId, balanceAfter>`, keyed on both `_txVersion` **and** `startingBalance`, computed over all transactions so filtered views still show true balances.

### Per-renderer fingerprints

Nearly every renderer carries a function-property fingerprint to skip redundant work: `renderTxList._fp`, `renderAllTxList._fp`, `renderStats._fp`, `renderSparklines._fp`, `renderTopSpending._lastKey`, `renderQuickCats._lastKey`, `populateTxCategoryFilter._lastKey`, `listenTransactions._lastMonthKey`.

`renderAllTxList` additionally does **keyed DOM reconciliation** — it indexes `.tx-row[data-tx-id]`, compares a per-row hash in `row.dataset.hash`, reuses matching nodes and removes orphans (`app.js:2726-2756`). `renderTxList` rebuilds its ≤5 rows wholesale.

`_preserveRemovingRows` (`:2595`) snapshots `.tx-row.removing` nodes mid-exit-animation and re-inserts them after a rebuild so a concurrent snapshot cannot interrupt the delete animation.

---

## Views

| Renderer | Line | Shows |
|---|---|---|
| `renderStats` | 3125 | Month income/expense; all-time balance = `startingBalance + income − expense − pending`; pending total and largest item. Tail-calls `renderSparklines` and `renderTopSpending`. |
| `renderTxList` | 2609 | Last 5 transactions with running balance; staggered 60 ms/row on first paint |
| `renderAllTxList` | 2683 | Full filtered list with keyed reconciliation |
| `renderTopSpending` | 3202 | Top 5 expense categories with budget bars, red + ⚠ when over |
| `renderSparklines` | 3272 | Three 30-day series; `dailyBalance` uses a single-pass prefix sum |
| `renderPendingList` | 3604 | Checkbox rows; hides the card on mobile when empty |
| `renderDaily` | 3651 | Selected day vs previous day, with ↑/↓/= |
| `renderMonthly` | 3736 | Month vs previous month, category breakdown with budget bars, pie + line charts |
| `renderMonthlyInsights` | 3865 | Up to 8 generated cards, each with a `pos`/`neg`/`warn`/`neutral` tone |
| `renderYearly` | 4026 | 12-month × category pivot with totals and averages |
| `renderCashflow` | 4057 | Month/income/expense/net/running balance; future months render `—` |

---

## Charting

**`_requirePlotly()` (`app.js:4147`) is dead code.** `index.html:28` already loads the full `plotly-2.27.0.min.js` eagerly in `<head>`, so `_plotlyReady` (`:4144`) is always `true` and the lazy path never runs. The consequence is that a ~3.5 MB render-blocking CDN script loads on every page view, while the smaller `plotly-basic` build the lazy loader would fetch is never used. **This is the single largest performance defect in the frontend.**

Theme changes are propagated by a `MutationObserver` on `documentElement[data-theme]` into `_chartThemeCallbacks` (`app.js:4125-4142`), keyed by stable id string rather than node, so re-registration overwrites instead of leaking detached closures.

`drawSparkline` (`:3407`) is hand-rolled SVG — smoothed path via midpoint cubic control points, gradient fill, dashed crosshair, and a transparent hit `<rect>` for pointer capture. A single shared `position:fixed` tooltip (`_sparkTip`, `:3355`) serves all three sparklines.

---

## UI patterns

**Bottom sheets.** The CSS is unusually deliberate (`styles.css:3220-3306`): the backdrop is transparent and never repaints, the dim lives on `::before` with an opacity-only transition, and the panel uses `translate3d` with `will-change:transform` and `contain:layout style`. Backdrop `z-index:800` sits deliberately *below* `.bottom-nav` so the FAB remains the dismiss affordance.

`wireBottomSheetDrag(panel, closeFn)` (`app.js:314`) attaches touch handlers to the drag handle only — the handle has `touch-action:none` so the panel's own scroll cannot fight the drag. Release past 80 px animates to `110vh`, waits 220 ms, strips inline styles, *then* calls `closeFn()` — ordered specifically to avoid a visible snap-back.

**Colour picker.** A singleton popover appended to `body`, with manual flip positioning scheduled via `rAF → rAF → setTimeout(_position, 0)` to get settled dimensions.

**Snackbar.** `_snack` (`:99`) drives the undo flow. The countdown bar is pure CSS; `show()` restarts only the animation when already visible, avoiding a layout flush.

---

## State

All state is module-level `let` in `app.js:1-35` with no encapsulation. A parallel undeclared surface lives on `window` (`_allDataLoaded`, `_dataLoaded`, `_checkAllDataLoaded`, `_newTxIds`, `_restoringTxId`), on function properties (the fingerprints above), and on DOM nodes (`row.dataset.hash`, `panel._dragWired`, `wrap._pieResizeObserver`).

~50 functions are published on `window` purely so inline `onclick=` attributes in `index.html` can reach them.

Persisted client state: `localStorage` — `theme`, `ft_uid`, `activeAccountId_{uid}`, `profileName_{uid}`, `nlpEnabled`, `skipDeleteConfirm`. `sessionStorage.pendingSetupAccountId` bridges `category-setup.js` → `app.js`.

---

## Theming

`theme.js` stamps `data-theme` on `<html>` from `localStorage` before paint. CSS uses a full semantic token set on `:root` overridden wholesale under `[data-theme="dark"]` (`styles.css:4-61`), with only ~16 rules needing an escape hatch beyond the token swap.

Two notes: the bootstrap IIFE is **duplicated four times** (`theme.js`, `index.html:17`, `login.html:14`, `category-setup.html:13`); and `styles.css` contains **zero `prefers-color-scheme` queries**, so a first-time visitor always gets light — while `landing.html:14` does the opposite and reads the system preference, so the landing page and the app can disagree.

---

## Loading and error states

Three-stage loading: `#pageLoader` overlay (themed by an inline script inside the div itself) → `body.auth-pending` hiding the chrome via `visibility:hidden` → `window._checkAllDataLoaded` gating the first render. Safety valve: `#pageLoader` carries `animation: loader-out … 6s forwards`, so it fades after 6 s regardless of whether data arrived — leaving a blank page rather than an error if anything stalls.

Errors are handled unevenly: **13 native `alert()` calls**, **12 silent `console.error` sites** where the user sees nothing, and structured error UX in only three places (the password modal's code→message map, the CSV import error panel, the NLP status banners).

Empty states are consistent — a single `.empty` class used across eight renderers, with the initial text also hardcoded in the HTML so the state is correct before JS runs.

---

## Known defects

### Correctness

> **Phase 4 (2026-12-20) fixed items 1, 2, 3 and 4 below.** They are kept because the *reason* each one happened is the useful part.

1. **✅ FIXED — Theme toggle did not redraw sparklines.** The theme callback fires (`app.js:4457`) but `renderSparklines` early-returns on a fingerprint of `count|sum|firstId` (`:3277`), which a theme flip does not change. The `isDark` branches never re-apply. *Verified.*
2. **✅ FIXED — Starting-balance edits left the balance sparkline stale.** The same fingerprint omits `startingBalance`, yet `dailyBalance()` depends on it. `renderStats._fp` *does* include it, so the stats update while the sparkline beneath them does not. *Verified.*
3. **✅ FIXED (wired, not deleted) — Dead date-range filter.** `#txDateFrom`, `#txDateTo`, `#txClearDates` exist in `index.html:644-657` with **zero references in `app.js`**. The two date inputs are visible and completely inert. *Verified.*
4. **✅ FIXED in Phase 2 — Double-escaping in the account switcher** (`app.js:4769`) — see SECURITY_AUDIT.md XSS-2. Also a UX bug: an account named `Bob's` populates the rename input with `Bob&#39;s`.
5. **`wireBottomSheetDrag` is not idempotent** (`:314`) — it unconditionally prepends a new handle. Only 2 of its 7 call sites guard with `panel._dragWired`.
6. **Stale closure in the pie `ResizeObserver`** (`:4432`) — the recursive re-render uses the `txList` captured at first draw, so a resize can repaint old data.
7. **`_once()` leaks on error** (`:47`) — the unsubscribe is only called on the success path.

### Fragility

- **Seven unguarded top-level listeners** (`app.js:3686, 4015, 4019, 4023, 4024, 4055, 4123`) do `document.getElementById(...).addEventListener(...)` with no null check. Rename any one of those ids in the HTML and the whole module throws at parse time — the app never boots.
- `app.js` is 4897 lines in one flat scope. `wireAddTxForm` alone is 836 lines (`1631-2466`); `wireSettingsDrawer` is ~335 (`431-766`).
- `switchAccount` monkey-patches `window._checkAllDataLoaded` and restores it from inside the patched function — reentrant switching corrupts the chain (see DATABASE.md Risk J).

### Duplication

- The nav-array literal `['bnDash','bnAnalytics','bnTransactions','bnSettings']` plus its map appears **11 times**. Adding a tab means editing six-plus places. *Verified.*
- `document.body.style.overflow` is set/cleared at **31 sites** with no counter — two simultaneously open overlays unlock scroll when either closes.
- The colour picker is implemented twice (`app.js:1252-1473` and `category-setup.js:30+`), including duplicated palette arrays.
- ~~Default categories defined three times~~ — **fixed Phase 3**: collapsed onto `Domain.cloneDefaults()`, 62 lines removed.
- The NLP flow is duplicated for the desktop bar and the sheet — ~200 near-identical lines (`app.js:1942-2029` vs `:2088-2192`) with divergent details.

### Dead code

`_requirePlotly` (§Charting); `_colorPickerCleanup` (only ever assigned a no-op); `window.syncSwatch` (commented "kept for safety"); `_txDetailEditing` (set once, never read); the third argument passed to `_makeColorPickBtn` by all three call sites though it takes two; a `setAttribute('title')` immediately followed by `removeAttribute('title')` (`:1352, 1369`); duplicate `@keyframes spin` in `styles.css:572` and `:2092`.
