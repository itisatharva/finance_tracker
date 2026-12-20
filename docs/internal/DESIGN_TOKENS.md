# Design Token Specification

Implementation spec for **A11Y-3** (contrast) and **UI-7/UI-8** (palette fragmentation, redundant dark overrides). Produced with the `design-system` skill's three-layer architecture. Every value below was solved programmatically and the ratios recomputed — none are hand-picked.

**Status:** specified, not implemented. Phase 2 work.

---

## Method

Hue and saturation are **preserved**; only lightness shifts, by the minimum needed to clear the threshold against the *worst-case* surface in each theme (light: `#FFFFFF`; dark: `#212121`). This keeps the product's visual identity intact — the greens still read as the same green.

---

## Layer 1 — Primitives (raw values, no semantics)

Current hues are kept as the fill/accent primitives. Text-safe variants are added alongside.

```css
:root {
  /* brand hues — unchanged, used as fills/accents */
  --c-green-500:  #00C97A;
  --c-red-500:    #E84545;
  --c-orange-500: #F59E0B;

  /* solved text-safe variants (light) */
  --c-green-700:  #007C4C;
  --c-red-700:    #D51A1A;
  --c-orange-700: #966006;

  /* solved white-on-colour fills (light) */
  --c-green-600:  #008853;
  --c-red-600:    #E42828;
  --c-orange-600: #A56A07;

  /* neutrals */
  --c-gray-900: #111111;  --c-gray-600: #595959;  --c-gray-500: #6B6B6B;
  --c-gray-400: #888888;  --c-gray-300: #B3B3B3;
}
```

---

## Layer 2 — Semantic

### Text scale — rebuilt, not just patched

The naive fix solved `--text-3` to `#6B6B6B`, which is **exactly the current `--text-2`** — collapsing three tiers into two. So `--text-2` moves to make room. All three tiers pass AA and stay visually distinct.

| Token | Light | on card | on page | Dark | on input | on page |
|---|---|---|---|---|---|---|
| `--text-1` | `#111111` | 18.88 ✅ | 17.20 ✅ | `#FFFFFF` | 16.10 ✅ | 19.56 ✅ |
| `--text-2` | `#595959` *(was `#6B6B6B`)* | 7.00 ✅ | 6.38 ✅ | `#B3B3B3` *(was `#999999`)* | 7.68 ✅ | 9.33 ✅ |
| `--text-3` | `#6B6B6B` *(was `#AAAAAA`)* | 5.33 ✅ | 4.85 ✅ | `#888888` *(was `#505050`)* | 4.54 ✅ | 5.52 ✅ |

`--text-3` previously failed in **both** themes (2.12:1 light, 2.00:1 dark) across ~40 rules — form labels, stat-card labels, empty states, transaction dates, placeholders, table headers.

### Status colours — split fill from text

This is the core of the fix: **keep the vivid hue for fills, add a darker variant for text.** In dark mode the existing values already pass, so only light mode changes.

| Role | Light | ratio | Dark | ratio |
|---|---|---|---|---|
| `--green` (fill/accent) | `#00C97A` | — | `#00C97A` | — |
| `--green-text` | `#007C4C` | **4.51** ✅ *(was 1.87)* | `#00C97A` keep | 7.39 ✅ |
| `--red` (fill/accent) | `#E84545` | — | `#E84545` | — |
| `--red-text` | `#D51A1A` | **4.50** ✅ *(was 3.35)* | `#EA5454` | **4.52** ✅ *(was 4.12)* |
| `--orange` (fill/accent) | `#F59E0B` | — | `#E87A0F` | — |
| `--orange-text` | `#966006` | **4.52** ✅ *(was 1.84)* | `#E87A0F` keep | 5.54 ✅ |

**Apply `--*-text` to:** `.stat-card .val`, `.tx-amount.income/.expense`, `.cf-pos/.cf-neg`, `.pending-item .p-amount`, `.pending-top-amt`, `.cmp-arrow`, `.tsc-budget.over`, `.settings-row.danger`, `.sheet-nlp-label`, `.acct-switcher-check`.
**Keep `--green`/`--red`/`--orange` for:** progress-bar fills, dots, chart series, tint backgrounds, borders.

> `.tx-amount` is 17.6px bold — **below** the 18.66px large-text cutoff, so it needs the full 4.5:1, not 3:1.

### White-on-colour fills

For `.btn-danger` and `.signout-confirm-btn`, where `#FFFFFF` sits on the colour:

| Token | Light | ratio vs white |
|---|---|---|
| `--green-fill-strong` | `#008853` | **4.52** ✅ *(was 2.18)* |
| `--red-fill-strong` | `#E42828` | **4.53** ✅ *(was 3.91)* |
| `--orange-fill-strong` | `#A56A07` | **4.50** ✅ *(was 2.15)* |

### Borders — split, do not blanket-raise

The mechanical fix solved `--border` to `#87879B` for 3:1. **That is the wrong fix.** WCAG 1.4.11 governs boundaries *required to identify a control*, not decorative dividers. Applying it to every hairline would turn each list separator into a hard rule and visibly change the product for no accessibility gain.

| Token | Light | Dark | Purpose |
|---|---|---|---|
| `--border` | `#E6E6EA` *unchanged* | `#262626` *unchanged* | decorative — list rows, card edges, dividers |
| `--border-interactive` | `#8A8A9A` (3.40:1) | `#6B6B6B` (3.02:1) | inputs, selects, controls whose boundary conveys the control |

### New semantic tokens — collapsing 11 redundant dark overrides

UI-8 found 17 `[data-theme="dark"]` rules, ~11 of which exist only because the token set stops at raw colours and never reaches semantic *roles*. These four tokens remove them:

```css
:root {
  --focus-ring:   rgba(17,17,17,.08);      /* replaces 4 dark overrides */
  --scrim:        rgba(0,0,0,.45);          /* unifies 3 values: .45/.52/.55 */
  --card-border:  transparent;              /* replaces .card/.stat-card override */
  --sheet-shadow: 0 -4px 40px rgba(0,0,0,.18);
}
[data-theme="dark"] {
  --focus-ring:   rgba(255,255,255,.10);
  --scrim:        rgba(0,0,0,.62);
  --card-border:  var(--border);
  --sheet-shadow: 0 -4px 40px rgba(0,0,0,.55);   /* fixes UI-9: black-on-black sheets */
}
```

Also missing and required by **UI-3** (currently used once, defined zero times — a live bug):

```css
:root                 { --bg-hover: #F1F1F4; }
[data-theme="dark"]   { --bg-hover: #232323; }
```

---

## Palette unification (UI-7)

Three palettes currently ship. `#0FA974` and `#F0EDE8` are **fossils of the landing page's palette** left behind by a migration that updated `:root` but not the literals.

- 14 `rgba(15,169,116,…)` tints use `#0FA974` while the adjacent text uses `--green` `#00C97A` — so a green pill's fill and its text are different greens (clearest case: `styles.css:969`).
- Fix: define `--green-rgb: 0 201 122` and rewrite every tint as `rgb(var(--green-rgb) / .1)`.
- `landing.html` should import the shared token block rather than redeclaring its own.

> The **font** divergence (DM Serif Display on landing) is a legitimate marketing/product distinction — leave it. Only the token divergence is a defect.

---

## Validation

Before Phase 2 is considered complete:

```bash
node .claude/skills/design-system/scripts/validate-tokens.cjs --dir public/
```

Plus re-run the contrast solver and confirm:
- every `--text-*` ≥ 4.5:1 on all four surfaces, both themes
- every `--*-text` ≥ 4.5:1 on all four surfaces
- `--border-interactive` ≥ 3:1
- zero `var(--bg-hover)` references resolving to undefined

**Manual check:** the three dashboard stat cards (income/expense/pending) in both themes — these are the figures the fix exists for.

---

## What this deliberately does not change

- The vivid hues themselves, as fills. The product still looks like itself.
- Decorative border weight.
- The motion system, radius hierarchy, or the light-shadow/dark-border elevation strategy.
- Landing-page typography.
