# Deployment, PWA & Offline

Firebase Hosting, project `itisatharva-ft`. Deploys on push to `main` via GitHub Actions.

---

## CI/CD — `.github/workflows/firebase-deploy.yml`

**Trigger:** `push` to `main` only. No `pull_request`, no `workflow_dispatch` (so no manual re-run without an empty commit), no path filters.

**Permissions:** `contents: read`, `actions: read`, `id-token: write` — minimal and appropriate. No `pull_request_target`, so there is no fork-PR secret exfiltration path.

**Four steps:**

1. **Generate `public/firebase-config.js`** — `node scripts/gen-firebase-config.mjs`. Values arrive via `env:`; a missing secret fails the step loudly. **Updated 2026-12-19:** this was a Python heredoc carrying ~100 lines of production auth logic inside YAML; it is now a committed script that local dev calls too, so there is one source of truth.

2. **Verify** — `npm run verify` (lint + 24 tests) runs before deploy, so a syntax error or an XSS regression fails the build.

3. **Stamp the SW version** — `sed -i "s/BUILD_TIMESTAMP/$(date -u +%Y%m%d%H%M%S)/g" public/sw.js`. Exactly one occurrence exists (`sw.js:11`).

4. **Deploy** — `FirebaseExtended/action-hosting-deploy@v0`, `channelId: live`, `projectId: itisatharva-ft`.

### Required secrets (9)

`VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`, `VITE_FIREBASE_MEASUREMENT_ID`, `FIREBASE_SERVICE_ACCOUNT`, and the auto-provided `GITHUB_TOKEN`.

The `VITE_` prefix is vestigial — there is no Vite anywhere.

---

## Service worker

`CACHE_NAME = 'ft-shell-' + CACHE_VERSION` where `CACHE_VERSION` is the literal `BUILD_TIMESTAMP` until CI replaces it.

**Fetch strategy** (`sw.js:71-127`), in order:
1. Pass through — non-GET, `BYPASS_HOSTS` (Firestore, Auth, gstatic, Google Fonts, `cdn.plot.ly`), non-http, or `_ping=`
2. Navigations → network-first, falling back to cache then `/index.html`
3. `url.search.includes('v=')` or `/icons/` → cache-first
4. Everything else → stale-while-revalidate

Install uses `addAll` (atomic — one 404 fails the whole install) then `skipWaiting()`. Activate deletes every `ft-shell-*` cache that is not current, then `clients.claim()`.

### Precache gaps

`SHELL_ASSETS` has 16 entries. Missing:
- **`firebase-config.js`** — the most load-bearing file in the app, loaded by every page, reaches the cache only opportunistically via SWR. Any eviction kills the app offline.
- 14 of 16 manifest icons, and `apple-touch-icon.png`
- Google Fonts and Plotly — deliberately bypassed, so **never available offline**

### Dead precache entries

`/styles.css`, `/auth.js`, `/category-setup.js` are precached under bare keys, but every page requests them with `?v=…`. `caches.match` does not ignore the query string by default, so **the precached copies are never served** — ~110 KB downloaded at install and never used. A cold offline first run therefore has no CSS.

The `?v=` stamps are hand-maintained and **already divergent**: `index.html:27` and `category-setup.html:17` say `v=1771054095282`; `login.html:18` says `v=1771067140680`. CI stamps only `sw.js`.

---

## The update UX

**There is no update toast.** Grep for `toast` in `pwa.js` returns zero. Both `sw.js:2` and `README.md:150` describe a feature that does not exist.

What actually happens: new SW installs → calls `skipWaiting()` itself → activates → wipes old caches → `clients.claim()` → `controllerchange` fires → **every open tab hard-reloads without warning** (`pwa.js:29`). No prompt, no consent, no deferral. Unsaved form state is lost.

`pwa.js:17` also dereferences `reg.waiting` unguarded; because install-time `skipWaiting()` has often already moved the worker out of the waiting state, this throws a `TypeError`. Harmless to the update itself, but a real latent throw.

---

## Hosting headers

| Route | Header | Verdict |
|---|---|---|
| `/sw.js` | `no-store` + `Service-Worker-Allowed: /` | **Correct and necessary** — makes the whole invalidation scheme work |
| `/icons/**` | `max-age=31536000, immutable` | Correct |
| `/manifest.json` | `max-age=86400` | Fine; the offline probe uses `cache:'no-store'` so the TTL doesn't poison it |
| `**/*.@(html\|js\|css)` | `no-store` | **Incoherent** — see below |

The blanket `no-store` is intentional (SW-only invalidation) and does guarantee no stale HTTP cache survives a deploy. But it is stricter than needed — it forbids even the disk cache — and it **directly contradicts the app's own `?v=` versioning**: those URLs are immutable by construction yet are the most aggressively uncacheable things on the origin at the HTTP layer, while `sw.js:100` simultaneously treats them as permanently immutable. The two layers disagree about the same files.

Net cost: **every cache hit for returning users depends on the service worker being installed and healthy.** There is no HTTP-cache safety net. Where SW registration fails (`pwa.js:25` only `console.warn`s), the app degrades to ~300 KB of JS/CSS plus a 3.3 MB `model.json` per navigation.

Also missing: any `rewrites` block (so deep links fall to the stock `404.html`), and all security headers (see SECURITY_AUDIT.md HDR-1).

---

## Cache layers

Two independent, deliberately separated layers:

| Layer | Owns |
|---|---|
| SW Cache Storage (`ft-shell-*`) | Static shell — HTML, CSS, JS, `model.json`, icons |
| Firestore IndexedDB | All user data, the offline write queue, snapshot cache |

`sw.js:36-46` bypasses every Firebase host, and Firestore's traffic is mostly non-GET anyway.

**Conflict surfaces:** a SW swap wipes the shell and force-reloads while IndexedDB survives untouched — new `app.js` against old persisted document shapes, with **no schema or version check anywhere**. And `clients.claim()` + `controllerchange` reloads *all* tabs simultaneously against the shared IndexedDB lease.

---

## Manifest

Correct: `scope`, `display`, `theme_color` (consistent across all four pages), and a complete 16-entry `any`/`maskable` icon set.

Issues:
- `start_url: /index.html` — but the auth gate treats `_path === '/'` as the *landing* page, so launching the installed PWA forces a `landing.html` redirect for signed-out users. No install attribution.
- `background_color: #F5F2EE` — **mismatches** the actual light background `#F4F4F7` (`index.html:21`), so the splash flashes a different cream.
- `orientation: portrait-primary` — locks installed *desktop* PWAs to portrait too, likely unintended given `pwa.js` has an explicit desktop install banner.
- No `id` (so changing `start_url` later would orphan existing installs) and no `screenshots` (disables the richer Chrome install UI).

Stray unreferenced files in `public/icons/`: `apple-touch-icon(1).png`, `icon-192x192(1).png`, `icon-512x512(1).png`.

---

## Risks

**R1 — ✅ FIXED 2026-12-19 (`npm run deploy` now refuses, and prints the two steps a hand-deploy must perform).** Previously `npm run deploy` was a bare `firebase deploy`, skipping the CI `sed`. That shipped `CACHE_NAME = 'ft-shell-BUILD_TIMESTAMP'` literally. Consequences: the cache name never changes across manual deploys, so no invalidation happens; and the activate cleanup deletes every *real* timestamped cache, since all start with `ft-shell-` and none equals the literal. Users then oscillate between full cache rebuilds as CI and manual deploys alternate.

**R2 — ✅ FIXED 2026-12-19 by the same guard. Was: a manual deploy ships no `firebase-config.js` at all.** It is gitignored and generated only in CI, so `firebase deploy` from a clean checkout uploads `public/` without it — taking production down with a blank page and no error (the 6 s loader fade hides the failure).

> **Treat `npm run deploy` as unsafe.** Deploy only by pushing to `main`.

**R3 — Timestamp cache-busting is maximally pessimistic.** A README-only commit changes the timestamp and re-downloads the full shell, including `model.json` (3.3 MB), for every user. A content hash would be strictly better.

**R4 — Unpinned third-party action.** `FirebaseExtended/action-hosting-deploy@v0` is a floating major tag with access to `FIREBASE_SERVICE_ACCOUNT`. Pin to a SHA.

**R5 — No rollback and no preview path.** `channelId: live` on a `push: main` trigger with no `workflow_dispatch` — a bad commit is live immediately and can only be reverted by another commit.

**R6 — ✅ FIXED 2026-12-19.** The ~100 lines of auth routing and Firestore init now live in `scripts/gen-firebase-config.mjs`. The workflow went from 171 to 52 lines.

**O1 — Plotly and fonts are never available offline.** `cdn.plot.ly` is bypassed while `app.js:4152` lazily loads from it; opening Analytics offline rejects with no user-facing handling. Fonts fall back to `sans-serif`.

**O2 — Unawaited cache writes.** `sw.js:90-91` and `:107-108` call `caches.open().then(c => c.put(...))` outside `event.waitUntil`, so the write can be killed when the SW terminates after the response resolves.

**O3 — Offline-queued writes are detected by a timing race.** `app.js:2421` races `addDoc` against an 800 ms timer and requires `!navigator.onLine`. On a captive portal, `navigator.onLine` is `true`, so the user sees "✓ Added!" for a write that will sit queued indefinitely. `pwa.js:195` has the same blind spot in standalone mode.

**O4 — `404.html` is the stock Firebase scaffold** — it literally says "This page was generated by the Firebase Command-Line Interface", has no link back to the app, no theme support, and is served for every unmatched route since there are no rewrites.
