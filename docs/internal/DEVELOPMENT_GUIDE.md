# Development Guide

---

## Running locally

```bash
npm run dev          # generates firebase-config.js, then serves on localhost
```

`predev` runs `scripts/gen-firebase-config.mjs`, which reads the root `.env`
(the seven `VITE_FIREBASE_*` keys) and writes `public/firebase-config.js`.
That file stays gitignored — it is generated, never committed.

CI calls the **same script** with the values supplied as GitHub Secrets, so
there is one source of truth rather than a repo copy and a YAML copy.

One manual step remains: add your localhost origin under
**Firebase Console → Authentication → Authorized domains**, or every sign-in
attempt fails.

Service-worker caveat: `sw.js` ships the literal `BUILD_TIMESTAMP` (CI stamps
it at deploy). Locally the cache name therefore never changes, so use
DevTools → Application → Service Workers → **Update on reload** while working,
or your edits will be served from a stale shell.

> Until 2026-12-19 this section read "the app does not run locally". The config
> generator lived only inside a Python heredoc in the deploy workflow, so a
> fresh clone produced a blank page with no error. That was ROADMAP DEV-1 and
> it is fixed.

---

## Deploying

**Push to `main`.** That is the only safe path.

Do **not** run `npm run deploy` or `firebase deploy` directly — both skip the CI steps that generate `firebase-config.js` and stamp the SW version. See DEPLOYMENT.md R1/R2; a manual deploy can take production down or permanently break cache invalidation.

---

## Conventions

Match the surrounding code. Observed and consistent:

- **2-space indent**, single quotes (~86% of string literals), semicolons.
- **Aligned assignments** in declaration blocks:
  ```js
  const bg       = document.getElementById('addTxSheetBg');
  const closeBtn = document.getElementById('addTxCloseBtn');
  ```
- **Box-drawing section separators** — `// ── Section ────────` and `// ═══════`.
- **Comments explain *why*, not *what*.** `app.js:1641-1660` is the model: it documents which specific frame-ordering change fixed the drawer jitter. Preserve comments like that; they encode fixes that took many commits.
- **Naming:** `_leadingUnderscore` for module-private; `camelCase` for functions; `renderX` for renderers, `wireX` for one-time event wiring, `listenX` for Firestore subscriptions, `loadX`/`saveX` for persistence.
- **Caching:** attach fingerprints as function properties (`renderStats._fp`) rather than module globals.
- **CSS:** semantic custom properties on `:root`, overridden wholesale under `[data-theme="dark"]`. 41 tokens. Breakpoints at 599/600/768/1024.
- **Escaping:** use `public/safe.js` — `esc()` for any user string going into `innerHTML`, `safeColor()` for colours rendered into `style=`, `csvCell()` for CSV fields.
- **Validation:** use `public/domain.js`. Never hand-roll an amount or date check — `Domain.validateAmount` / `isRealDate` / `validateTransaction` are the only definitions, and they are mirrored in `firestore.rules`. **If you change a value in `LIMITS` you must change it in the rules too**; `test/domain.test.mjs` fails the build otherwise.
- **Design system:** use `--fs-*` / `--s-*` / semantic role tokens for anything new or edited (DESIGN_SYSTEM.md). Never add a raw hex or a one-off gap — that is how 34 font sizes and two coexisting palettes happened.
- **Feedback:** `toast(msg, {variant})` for transient messages, `fieldError(input, msg)` for validation. **Never `alert()`** — it blocks the thread, cannot be themed, and cannot say which field is wrong.
- **Accessibility:** any clickable non-button element needs `role="button"`, `tabindex="0"` and a keydown handler — or just use a `<button>`. Never add `outline: none` without a `:focus-visible` replacement. New overlays must be added to the `OVERLAYS` list in the overlay controller, or they get no Escape, focus trap or focus restore.
- **Logging:** use `public/log.js` — `Log.error('scope', 'what failed', { error })`. Never `console.*` directly and never `.catch(console.error)`, which discards which operation failed. `Log` redacts passwords, tokens, keys and emails. Prefer `textContent` where no markup is needed. **Never** use `esc()` inside an `onclick`/`onchange` attribute — it is an HTML-text escaper and is unsafe in a JS context (see SECURITY_AUDIT.md XSS-2).

---

## Testing

```bash
npm run verify       # lint + unit tests — what CI runs
npm run lint         # syntax, JSON validity, and two regression guards
npm test             # 24 unit tests
```

`scripts/check-syntax.mjs` is a deliberate stand-in for a linter (the project
has no build step, so a syntax error ships straight to production). Beyond
`node --check` on every `public/*.js` and JSON validity, it enforces two rules
that encode defects this codebase actually shipped:

- **no unguarded top-level `getElementById().addEventListener()`** — renaming a
  single id in the HTML used to throw at parse time and the app never booted
  (FRAG-1). Use the `on(id, evt, fn)` helper instead.
- **no raw interpolation of user-controlled data into `innerHTML`** — the
  SEC-1/3/4 XSS class. Route it through `esc()` from `public/safe.js`.

`test/` covers the escaping helpers, the CSV export→import round trip, CSV row validation, the business rules in `domain.js`, the client↔rules limit sync, and log redaction — 65 tests.
That round-trip suite exists because the SEC-5 fix *broke import*: quoting every
exported field left stray quotes on the date and type columns, and `parseCSV`'s
naive `split(',')` silently dropped every row. The tests caught it; a browser
spot-check would not have.

**Still missing:** no browser or end-to-end coverage. Anything touching the DOM,
Firestore, or auth must still be verified by hand. Be correspondingly careful in
the shared-mutable-state areas (`switchAccount`, the undo timer, the render
caches) where failures are silent rather than loud.

---

## Before you deploy

`npm run verify` is necessary, not sufficient. It has passed while production
was blank.

The generated `public/firebase-config.js` is the app's single most load-bearing
file and it is **not** in the repo, so nothing you read in a diff tells you
whether it is correct. `test/config.test.mjs` enforces the contract, but after
any change to `scripts/gen-firebase-config.mjs`, also do this:

```bash
npm run gen:config
cd public && python3 -m http.server 5057 &
npm run qa:browser
# then load http://127.0.0.1:5057/index.html and check for exceptions
```

A signed-out load should **redirect to landing.html with no exception**. If
`app.js` throws, you get a blank page, not an error — `body.auth-pending`
keeps the chrome hidden and the loader fades after 6s, so the failure is
silent and looks like a styling problem.

Note the harness (`qa:harness`) stubs its own `firebaseReady`, so it will
**not** catch a regression in the real generator. Test against `public/`.

---

## Visual QA

The app can be driven for real — no dependency required. Brave is Chromium, so
`scripts/shoot.mjs` talks to it over the DevTools Protocol using Node 22's
built-in `WebSocket`.

```bash
npm run qa:browser    # headless Brave on :9222, throwaway profile
npm run qa:harness    # /tmp/ft-harness: public/ with firebase-config.js stubbed
cd /tmp/ft-harness && python3 -m http.server 5056 &
npm run qa:shoot -- http://127.0.0.1:5056/index.html /tmp/x.png 700 900
```

`shoot.mjs` reports horizontal overflow, the elements causing it, and any
console errors — so a regression shows up as data, not just a picture.

The harness stubs **only** `firebase-config.js`; everything else is the real
file. Its sample data never leaves `/tmp`.

**Three defects in Phases 4–5 were found only by doing this**, including an
overlay controller that watched the wrong element and so never fired at all
while the lint rule confirmed it "existed". Static checks prove a thing is
present; only driving it proves the thing works.

---

## Debugging

| Symptom | Look at |
|---|---|
| Blank page, no errors | run `npm run gen:config`; otherwise `body.auth-pending` was never removed — check `app.js:173` was reached |
| Redirected to landing while signed in | Fixed in Phase 2 (AUTH-1). If it recurs, check `scripts/gen-firebase-config.mjs` — the gate must await `authStateReady()` |
| Changes not appearing | SW serving a stale shell — DevTools → Application → Service Workers → "Update on reload"; locally the cache name never changes |
| A view silently fails to update | A render fingerprint that omits the changed input — ARCHITECTURE.md Defects 1-2 |
| Transaction deleted in UI but still present | Fixed in Phase 2 (DATA-4/5) — the doc ref is captured at delete time and flushed on unload |
| App never boots after an HTML edit | Fixed in Phase 2 (FRAG-1) — `on()` warns instead of throwing; `npm run lint` guards it |
| NLP reports "model not loaded" | `loadModel` has no `.catch`; one failed fetch poisons it for the session. On Safari < 16.4 the regex lookbehind kills the whole engine |
| Amount parsed wrong by 1000× | No `k`/lakh support — NLP_ENGINE.md Defect 2 |
| Firestore write rejected with `permission-denied` | The hardened rules reject it. Check the field set and limits against API_REFERENCE.md § Write contract — unknown fields are now rejected |
| CSV rows silently missing | They are no longer silent: the import panel lists the line number and reason for each rejected row |
| A control does nothing when clicked | `npm run lint` checks the date filter specifically; for others, grep `app.js` for the element id — the audit found three rendered-but-inert controls |
| Overlay traps focus or Escape does nothing | It is probably missing from `OVERLAYS` in the overlay controller in `app.js` |

Useful: `window._allDataLoaded`, `window._dataLoaded`, `transactions`, `activeAccountId`, and `accounts` are all reachable from the console.

---

## Before you start

1. Read `CLAUDE.md`, then the relevant file here.
2. **Verify the docs against the source** — never trust them over the code. If you find drift, correct it.
3. Check whether the area you're touching is listed in Known Issues; several defects are load-bearing (the frame-split in the add-tx drawer, the deliberate `catDocRef()` snapshot in `closeCatsModal`).
4. Note that `app.js` is one 4897-line flat scope — grep for the function, don't assume module boundaries.

## Before you finish

- [ ] `npm run verify` passes
- [ ] Change verified in the browser (there is still no E2E coverage)
- [ ] Affected `CLAUDE.md` sections updated
- [ ] Affected `docs/internal/` files updated; outdated statements **removed**, not just appended to
- [ ] New dependencies and env vars documented
- [ ] Significant decisions recorded in CHANGE_HISTORY.md with the reasoning
