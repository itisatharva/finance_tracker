# Design System

The reusable visual language for Finance Tracker. Three layers — **primitive → semantic → component** — so a theme swap changes one layer and nothing else.

**Status:** superseded in part by **`public/theme.css`** (Visual System v2, 2026-12-20) — a Swiss-minimal reskin layered over `styles.css`.

> **Why a layer, not a markup rewrite.** `app.js` queries **226 element IDs and 88 classes**; `index.html` carries 253 classes across 853 rules. Rewriting that blind is exactly how this project shipped a blank production page. `theme.css` changes the visual language completely while touching no hook, and reverts by deleting one `<link>`.

> **This is not a rebrand.** The product's existing identity — DM Sans, the near-black `--ink` primary, the vivid green/red/orange status trio, the generous `--r-xl` card radius, the sheet-on-mobile/modal-on-desktop pattern — is preserved. What changes is *consistency*: the same decision made once instead of 34 times.

---

## Design direction

The app is a **personal finance tool used daily, often one-handed, often in a hurry**. That dictates the direction more than taste does:

| Principle | Consequence |
|---|---|
| **Numbers are the content** | Amounts get the strongest weight and the highest contrast. Decoration never competes with a figure. |
| **Calm by default, loud only for money** | One near-black primary (`--ink`) carries actions. Colour is reserved for income / expense / pending — it *means* something, so it cannot be spent on ornament. |
| **Dense but not cramped** | A finance dashboard is a table of facts. Tighten rhythm rather than adding whitespace that pushes figures below the fold. |
| **Touch-first, desktop-capable** | Mobile is the primary surface. Desktop gets more columns, not a different product. |
| **Motion explains, never entertains** | The existing motion work is genuinely good and stays as-is. |

---

## Layer 1 — Primitives

Raw values. Never referenced directly by a component.

### Colour

```
Neutrals   #111111  #595959  #6B6B6B  #888888  #B3B3B3  #E6E6EA  #F4F4F7  #FFFFFF
Dark       #0C0C0C  #181818  #1C1C1C  #212121  #262626
Green      #00C97A (fill)   #007C4C (text, light)
Red        #E84545 (fill)   #D51A1A (text, light)   #EA5454 (text, dark)
Orange     #F59E0B (fill)   #966006 (text, light)   #E87A0F (dark)
```

Every value is also exposed as an RGB triple (`--green-rgb: 0 201 122`) so tints can be written `rgb(var(--green-rgb) / .1)` instead of hardcoding a second, different green — which is exactly how 16 `rgba(15,169,116,…)` fossils from a previous palette survived next to `--green: #00C97A`.

### Type scale

The file had **34 distinct font sizes**, including six inside a 0.06rem band (`.82 .83 .84 .85 .875 .88`). Six sizes that close is not a hierarchy; it guarantees that two labels which should match differ by half a pixel. Collapsed to nine steps:

| Token | rem | px | Use |
|---|---|---|---|
| `--fs-1` | 0.6875 | 11 | micro-labels, nav labels |
| `--fs-2` | 0.75 | 12 | meta, timestamps, hints |
| `--fs-3` | 0.8125 | 13 | secondary body, table cells |
| `--fs-4` | 0.875 | 14 | body, buttons, inputs |
| `--fs-5` | 1 | 16 | emphasised body, card titles |
| `--fs-6` | 1.125 | 18 | section headings |
| `--fs-7` | 1.375 | 22 | panel titles |
| `--fs-8` | 1.75 | 28 | view titles |
| `--fs-9` | 2.25 | 36 | hero figures |

Weights: `400` body · `500` medium · `600` labels and list primaries · `700` figures. Nothing else.

### Spacing scale

15 ad-hoc gap values and 40+ padding combinations, including `gap: 7px`, `padding: 9px 22px`, `margin-bottom: 13px`. A 4px scale:

| Token | px | | Token | px |
|---|---|---|---|---|
| `--s-1` | 4 | | `--s-6` | 24 |
| `--s-2` | 8 | | `--s-7` | 32 |
| `--s-3` | 12 | | `--s-8` | 40 |
| `--s-4` | 16 | | `--s-9` | 48 |
| `--s-5` | 20 | | `--s-10` | 64 |

Sub-4px values (hairlines, dot offsets) stay literal — they are optical, not rhythmic.

### Radius & elevation

`--r-sm 8` · `--r-md 12` · `--r-lg 16` · `--r-xl 24` · `--r-pill 999`.
Nesting rule: an outer container is rounder than the rows inside it. This was already the intent and is preserved.

---

## Layer 2 — Semantic

What the token *means*, not what it looks like. This layer is why ~11 of the 18 `[data-theme="dark"]` overrides were unnecessary: the old token set stopped at raw colours and never reached roles, so every component invented its own dark escape hatch.

| Token | Role |
|---|---|
| `--bg-page` `--bg-card` `--bg-input` `--bg-subtle` `--bg-hover` | surfaces |
| `--text-1` `--text-2` `--text-3` | three distinct, all ≥4.5:1 in both themes |
| `--green-text` `--red-text` `--orange-text` | colour carrying **text** |
| `--green` `--red` `--orange` | colour as **fill** — bars, dots, chart series, tints |
| `--ink` `--ink-fg` | primary action |
| `--border` | decorative dividers |
| `--border-interactive` | control boundaries (≥3:1, WCAG 1.4.11) |
| `--focus-ring` | one ring, both themes |
| `--scrim` | overlay dim — replaces three different values (.45/.52/.55) |
| `--card-border` | `transparent` light, `var(--border)` dark |
| `--sheet-shadow` | theme-aware; the hardcoded black shadows were invisible on dark |

**The fill/text split is the single most important rule here.** `--green` at `#00C97A` is 1.99:1 on the page background — fine as a progress bar, unreadable as a number. Use `--green-text` whenever the colour *is* the text.

---

## Layer 3 — Components

### Button

| | Default | Hover | Active | Disabled | Focus |
|---|---|---|---|---|---|
| **Primary** | `--ink` / `--ink-fg` | lift 1px | no lift | 50% opacity | 2px `--focus-ring`, 2px offset |
| **Secondary** | transparent, `--border` | `--bg-hover` | — | 50% | same |
| **Danger** | `--red-fill-strong` / white | darken | — | 50% | same |
| **Ghost** (`.btn-sm`) | transparent, `--border` | `--bg-hover` | — | 50% | same |

`.btn-sm` is a **size** modifier only. It previously re-set background/colour/border and, being declared later at equal specificity, silently defeated `.btn-primary` — making "Log All" identical to "Cancel".

Minimum hit area **44×44** on coarse pointers, via a pseudo-element so the visual size is unchanged.

### Surfaces

One elevation strategy: **shadow in light, border in dark**. That was already the `.card` intent; six other card-like components (`.cmp-card`, `.chart-wrap`, `.monthly-summary`, `.insight-card`, `.yearly-wrap`, `.date-row`) used a visible border in both themes, so three elevation treatments appeared in one grid column. `--card-border` + `--card-shadow` unify them.

### Overlays

Bottom sheet ≤768px, centred modal ≥769px. Both get: `--scrim`, Escape, focus trap, focus restore, `visibility:hidden` when closed.

**The breakpoint is 768/769 everywhere.** Sheets previously flipped at 599/600 while navigation flipped at 768/769, so the entire 600–768 band rendered a desktop modal *underneath* the mobile bottom nav.

### State components

| State | Pattern |
|---|---|
| Loading | shimmer skeleton matching the final shape — never an empty state |
| Empty | icon + title + one-line body + action where one exists |
| Filtered-empty | as empty, plus **Clear filters** |
| Error | `.state-error` — title, cause, **Retry** |

"No pending amounts" showing during load is a false statement to the user: it says the data is gone, then contradicts itself.

---

## Migration policy

Tokens and scales are **declared and available**. Existing rules are migrated only where the change is verifiable without a browser:

**Migrated** — palette fossils, semantic tokens, breakpoints, dark-mode defects, duplicate blocks, button skins, contrast.

**Not migrated** — the 34 font sizes and 15 gap values are *not* force-mapped onto the scales. Rewriting 600+ declarations blind would be precisely the "uncontrolled visual redesign" the phase rules prohibit, and there is no browser here to catch the regressions.

**Rule going forward:** new and edited rules use `--fs-*` / `--s-*`. The scales converge as the file is touched, with each change visually checkable in isolation.

---

## References

Contrast arithmetic and the solver output: [DESIGN_TOKENS.md](DESIGN_TOKENS.md).
Outstanding visual findings: [UI_UX_AUDIT.md](UI_UX_AUDIT.md).


---

## Visual System v2 (`public/theme.css`)

Direction taken from the `ui-ux-pro-max` design system — **"Minimalism & Swiss Style"**, which it ranks best-for-dashboards. Three of its outputs were **rejected**, because a dataset recommendation is not an instruction:

| Skill output | Decision |
|---|---|
| Style: Swiss minimalism, grid-based, high contrast | **Accepted** — matches a ledger |
| Type: Caveat / Quicksand (handwritten, "personal blogs, invitations") | **Rejected** — fights a product whose content is numbers; DM Sans kept |
| Palette: trust-blue `#1E40AF` on `#0F172A` | **Rejected** — discards the existing green/red/amber semantics for a colour with no meaning here |
| Pattern: "Product Demo + Features" (Hero → video → CTA) | **Rejected** — a landing-page structure, not an app dashboard |

### What changed

- **Structure over shadow.** Cards are hairline-bordered and flat. Swiss layouts are built from rules.
- **Chrome is monochrome.** Colour is spent only on income / expense / pending. Category badges went from coloured tints to neutral, so nothing competes with a figure.
- **Tabular numerals** on every amount. Proportional digits make a column of figures shift width as values change — the most visible typographic failure in a ledger.
- **Labels as signage** — 11px, 600, `.07em` tracking, uppercase, so they stop competing with the number they describe.
- **Lists are rules, not cards.** Transaction and pending rows are separated by hairlines instead of chunky filled blocks: denser, calmer, far easier to scan.
- **Tighter radius family** (8/10/14/18) — less bubbly, more instrument.

### Mobile / PWA

- **2-up stat grid** with Balance and Pending spanning. Measured at 375px, the previous single column rendered each card ~320px tall, so four cards filled the entire first screen before a single transaction. Balance spans because it is the headline figure, not a peer.
- Safe-area insets on nav and sheets (these only resolve because `viewport-fit=cover` is now set).
- `display-mode: standalone` gets its own top inset — no browser chrome to borrow.
- 16px inputs on coarse pointers; 44px minimum control height.

### Enforced by tests

`test/theme.test.mjs` **computes** contrast ratios from the declared tokens rather than asserting a fixed number, so a palette tweak that drops below AA fails the build. It caught light `--text-3` at 4.24:1 during this work. It also pins the fill/text split, tabular numerals, hairline surfaces, the 2-up grid, load order, precaching and safe areas.


---

## Dashboard rules (`dashboard-design` skill)

Applied from **abdiraimov-otabek/dashboard-design-skill**. Its *house style* is
overridden by this project's own system, exactly as the skill directs
("A project's own design system wins over this"). What was adopted are its
**rules** — and the dashboard was breaking four of them.

| Rule | What was wrong | Fix |
|---|---|---|
| **Quiet** — "bright or warm colour only on what needs attention" | All four KPI figures were coloured whether or not anything was wrong. When everything shouts, nothing is salient and the eye has nowhere to land. | Income / Expense / Balance figures go to ink. Pending keeps its warm hue — unsettled money is by definition something to act on. Transaction rows keep their hue: there colour is *categorical*, not an alarm. |
| **Context** — "every headline number answers 'compared to what?'" | A figure and a sparkline, no baseline. Is ₹11,389 good? | A delta against the **same elapsed days** last month, with an exact-values tooltip. Not the whole of last month — the skill's trap is "a partial period compared with a full one as a red delta". |
| **Wordless** — "zero sentences outside tooltips and empty states" | "Tap the circle when money is credited." sat under a heading, reading as a paragraph in a row of numbers. | Moved to the heading's `title`. |
| **Goal beside the number** — "shows value, goal and what is left" | Showed `spent / budget` and stopped short of the remainder, which is the part the reader wants. | `₹4,940.00 left`, or `over by ₹X` when exceeded. |
| **Attention lives on the data** | Over-budget was an emoji plus a colour swap. | An `OVER` chip on the row itself, legible without colour (rule 8: red/green alone is invisible to ~8% of men). |

**Deltas follow meaning, not direction.** Expenses *down* renders green; income *up* renders green. Both carry ▲/▼ so the sign survives without colour. A missing baseline says "— no last month" rather than inventing a 0%.

### A bug this surfaced

The over-budget bar override initially did nothing: `renderTopSpending` writes the fill colour **inline** from the category's own colour, so a stylesheet rule loses. It *looked* correct only because the first budgeted category happened to be red. Verified by forcing the state on a non-red category — "Bills & Utilities" went orange → red once `!important` was added.

Enforced by `test/dashboard.test.mjs`, which names each rule it checks.
