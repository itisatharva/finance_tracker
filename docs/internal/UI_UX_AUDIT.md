# UI/UX Audit

**Audited:** 2026-12-19 (Phase 1) · **Remediated:** 2026-12-20 (Phases 4–5)

---

## Method

Static source analysis **plus real browser verification**.

Brave (Chromium 159) is installed locally, so it was driven headless over the DevTools Protocol with a throwaway `--user-data-dir` — the developer's real profile, cookies and extensions were never touched. The driver (`scripts/shoot.mjs`) uses Node 22's built-in `WebSocket`, so **no dependency was added** to a project whose zero-dependency stance is deliberate.

The dashboard is behind an auth gate, so `scripts/make-harness.mjs` copies `public/` to `/tmp` and swaps **only** `firebase-config.js` for a stub. The real `styles.css`, `app.js`, `domain.js`, `ui.js` and markup all execute unchanged. **The sample data lives only in `/tmp` and is never written into `public/`** — Phase 5's rule against hardcoded sample data in production interfaces holds.

```bash
npm run qa:browser   # headless Brave on :9222, throwaway profile
npm run qa:harness   # build /tmp/ft-harness
npm run qa:shoot -- <url> <out.png> [w] [h]
```

| | Status |
|---|---|
| Screens actually rendered and inspected | **Yes** — landing, dashboard (light + dark), add-transaction sheet |
| Viewports measured for overflow | **Yes** — 375 / 600 / 700 / 768 / 1280, all clean |
| Interactions exercised | **Yes** — sheet open, Escape, focus trap, focus restore, toasts, inline field errors |
| Console errors captured per page | **Yes** |

**This found three defects static analysis could not**, listed below.

---

## Defects found by actually driving the UI

**1. The overlay controller never fired — my own Phase 4 bug.**
The `.open` class flips on the **backdrop** (`#addTxSheetBg`), but the controller watched the **panel** (`#addTxSheet`), which never receives it. So focus trap, focus restore and Escape were dead for every sheet, while the lint rule happily confirmed the controller "existed". Fixed by watching backdrops and trapping focus in their paired panels. Verified after the fix: focus moves to `#addTxCloseBtn` on open, Escape closes, focus returns to `#bnAddTx`.

**2. A 3+1 orphan stat card between 641–768px.**
`.stats-row` uses `auto-fit minmax(200px,1fr)`, which yields **three** columns for **four** cards in that range, stranding "Pending" alone beside a large gap — and truncating its label to "Office rei…". The 2-column override stopped at 640px, a leftover of the old 599/600 vs 768/769 split. Now 2×2 across the whole mobile band.

**3. A harness-only false alarm, correctly dismissed.**
The inline field error first appeared hidden. Measurement showed it rendering at 348×19px, correctly coloured, and topmost at its own centre — the occluder was the PWA install banner, an artifact of headless. No app change made.

---

## Confirmed working

- Bottom sheet stays a **sheet** at 700px (the band that previously rendered a desktop modal under the mobile nav).
- The bottom nav sitting above an open sheet is **intentional** — the FAB gains `.open` and becomes the × dismiss. Verified, and deliberately not "fixed".
- Contrast: income/expense/pending read clearly in both themes.
- Category badges (UI-10) legible on their tints in both themes.
- Toasts stack, colour-code, carry a Retry action, and clear the bottom nav.
- Inline field errors render with `aria-invalid` + `aria-describedby`.
- **Zero horizontal overflow at every viewport tested**; zero console errors on the dashboard.

---

## What was genuinely wrong

Grouped by root cause rather than by screen, because almost every symptom traced to one of four systemic causes.

### 1. The token system stopped at raw colour

41 custom properties covering colour, shadow and radius — **no spacing, type, easing, z-index or role tokens**. Every component therefore invented its own values, and dark mode needed an escape hatch each time it hit a role the tokens didn't express.

| Symptom | Evidence |
|---|---|
| 34 distinct font sizes, six inside a 0.06rem band | `.82 .83 .84 .85 .875 .88` |
| 15 gap values incl. `7px`, `3px`; 40+ padding combinations | `gap: 7px` at two sites |
| 18 `[data-theme="dark"]` overrides, ~11 of them pure token gaps | four separate dark overrides of *the same* focus ring |
| Three different scrim values in one flow | `.45` / `.52` / `.55` |
| **`--bg-hover` referenced once, declared zero times** | hover resolved to `unset` — the pill *disappeared* |

### 2. Two palettes shipped in one product

`#0FA974` and `#F0EDE8` are the **landing page's** colours, left behind by a migration that updated `:root` but not the literals. The result: inside the app, every green *tint* was `#0FA974` while every green *text* was `#00C97A` — a pill whose fill and text were different greens (clearest at `styles.css:969`). **17 occurrences.**

### 3. Two different mobile/desktop boundaries

Sheets flipped at 599/600; navigation flipped at 768/769. Across the **entire 600–768px band** — iPad portrait, large Android landscape, foldables — the add-transaction sheet rendered as a *centred desktop modal* at `z-index:800` while the **mobile bottom nav floated over it** at `950`, unblurred and still clickable. The snackbar had the same split and landed on top of the nav, covering two tabs for the full 4-second undo window.

### 4. Colour carried meaning it couldn't support

`--green #00C97A` is **1.99:1** against the page background — under half the AA floor — and it was the colour of every income amount. `--text-3` failed in *both* themes across ~40 rules. `.tx-badge` used the raw category colour for both fill and text, so a pastel category rendered near-white on near-white.

---

## Fixed

| Item | Fix | Verified by |
|---|---|---|
| A11Y-1 keyboard access | focus ring, operable rows, `wireRoleButtons()` | lint invariant |
| A11Y-2 overlays in tab order | `visibility:hidden` when closed | lint invariant |
| A11Y-5 no focus management | one shared overlay controller | — |
| A11Y-3 contrast | text-safe token variants; all six ≥4.5:1 | contrast solver + test |
| A11Y-6 reduced motion | single media block | lint invariant |
| A11Y-7/9 semantics | `<main>`, skip link, `h1`, nav labels, named checkbox | lint invariant |
| UI-1 safe areas | `viewport-fit=cover` × 5 pages | lint invariant |
| UI-2 iOS zoom | 16px on coarse pointers | — |
| UI-3 `--bg-hover` | declared both themes | **undefined-token lint rule** |
| UI-4 `.btn-sm` masking primary | size-only modifier | test |
| UI-5/6 breakpoint split | one boundary at 768/769 | test |
| UI-7 palette fossils | 17 → 0, tints share the triple | test |
| UI-8 token gaps | `--scrim` `--card-border` `--sheet-shadow` `--focus-ring` | test |
| UI-9 dark-mode defects | theme-aware shadow; snackbar border/progress | test |
| UI-10 badge contrast | readable text colour over the tint | test |
| UI-14 duplicate blocks | dead `.auth-card`, duplicate `@keyframes spin` | test |
| UX-1 native dialogs | **17 `alert()` → 0**; toast + inline field errors | test |
| UX-2 false empty states | skeletons + `aria-busy` | test |
| UX-3 no error state | `renderErrorState()` + listener error callbacks | — |
| §7 inert date filter | wired, not deleted | lint invariant |
| Card elevation | one strategy across 8 surfaces | test |

**`alert()` → inline field errors matters more than it looks.** Five of the thirteen were form validation. The user dismissed an OS dialog, lost sheet focus, and was told *something* was wrong but not *which field*. Errors now attach to the offending control with `aria-invalid` + `aria-describedby`, so a screen reader announces them on focus — the app previously had zero of both.

---

## Deliberately not changed

Phase 1 identified work that is already good. Changing it would be churn:

- **The motion system.** Easing curves, durations, compositor-only properties, `will-change` placement, and the deliberate omission of `background` from the FAB transition. The comment block at `styles.css:3220-3305` is the best documentation in the codebase, and `app.js:1641-1660` records the frame-split that took ten commits to find.
- **Sheet-on-mobile / modal-on-desktop.** Correct platform convention. The bug was the *breakpoint*, not the pattern.
- **Shadow-in-light / border-in-dark elevation.** A defensible strategy; it just wasn't applied consistently.
- **The auth card flip, sidebar pill geometry, DM Sans/DM Serif pairing, radius hierarchy.**
- **The 34 font sizes and 15 gap values.** Scales are now *declared*, but existing rules are **not** force-migrated — rewriting 600+ declarations with no browser to catch regressions is exactly the uncontrolled redesign the phase rules prohibit. See DESIGN_SYSTEM.md § Migration policy.

---

## Outstanding

Verified this phase, so **no longer** outstanding: the 600–768 band, contrast, toasts, focus trap, the date filter's wiring.

Still not exercised:

1. **Analytics / Transactions views** — only the dashboard was driven. Charts (Plotly) and the yearly/cashflow tables are unverified.
2. **`category-setup.html` and `login.html`** — rendered but not interaction-tested.
3. **Real-device behaviour** — headless Chromium is not iOS Safari. `viewport-fit=cover`, the 16px input rule and `env(safe-area-inset-*)` need a physical notched iPhone.
4. **Skeletons** — the harness resolves instantly, so the loading state never appears long enough to inspect.
5. **Not attempted:** `A11Y-4` (placeholder-as-label in onboarding), `A11Y-7` (table `scope`/`<caption>`), `UI-15` (type/spacing migration), `UI-16` (three close-button skins, two inline-confirm patterns, three NLP inputs), `UX-4` (CSV flow), `N2` (account delete still uses `confirm()`).

### How to get verification

```bash
npm run gen:config     # needs a .env with the seven VITE_FIREBASE_* keys
npm run dev            # serves on localhost
```
Then add the localhost origin under **Firebase Console → Authentication → Authorized domains**, or sign-in fails and the dashboard never renders.
