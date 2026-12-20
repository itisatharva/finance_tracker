# NLP Engine

Two halves: on-device inference (`public/nlp.js` + `public/model.json`) and an untracked Python training pipeline (`finance-nlp/`, gitignored).

> **The README's description of this subsystem is substantially inaccurate.** Corrections are tabulated at the end. Treat this document as the source of truth.

---

## What it actually is

**TF-IDF (uni + bigram, sublinear) → multinomial logistic regression over 29 classes.** Not Naive Bayes. The header comment at `nlp.js:2` ("TF-IDF + Logistic Regression") is correct; the README is not.

There is **one** classifier, not two. Category is the only thing predicted by the model. Income-vs-expense is decided by a hardcoded keyword lookup.

### Verified model facts

```
keys:    vocabulary, idf, coef, intercept, classes, ngram_range, sublinear_tf
classes: 29
vocab:   5000  (1043 unigrams / 3957 bigrams)
coef:    29 × 5000 = 145,000 floats
size:    3,372,307 bytes (3.22 MB)
```

`public/model.json` and `finance-nlp/model.json` are byte-identical (MD5 `11df3d816edf0cb03a42f6bf070278af`).

The 29 classes are the **union** of two different taxonomies — `generate_data.py`'s 15 and `retrain_from_csv.py`'s 15, minus the one overlap. This produces direct semantic collisions: `Bills` vs `Bills & Utilities`; `Travel` vs `Transport` vs `Ticket`; `Food & Dining` vs `Meal`/`Breakfast`/`Snacks`/`Tea`/`Grocery`. Probability mass splits across near-synonyms, systematically depressing confidence.

---

## Inference pipeline (`nlp.js`, 600 lines)

Single IIFE exporting `window.NLP = { parse, preload, loadModel, matchToUserCategories }`. `parse(text)` always returns an **array**.

1. **Segment split** (`:230`) — three strategies, first that yields >1 amount-bearing segment wins: newline, then comma/`and`, then amount-boundary slicing.
2. **Tokenise** (`:19`) — lowercase, strip to `[a-z0-9₹\s]`, unigrams + adjacent bigrams.
3. **Vectorise** (`:34`) — sublinear TF `1 + ln(count)` × idf, L2-normalised. Correctly mirrors sklearn *given identical tokenisation* — see Defect 1.
4. **Amounts** (`:90`) — one regex; date tokens stripped first (`:77`).
5. **Date** (`:110`) — ordered cascade of relative and explicit forms, defaulting to today.
6. **Intent** (`:194`) — **not ML.** 11 expense words, 10 income words, else a category-name lookup against `INCOME_CATS`.
7. **Category** (`:300`) — `argmax(softmax(intercept + coef · vec))`.
8. **Note** (`:206`) — regex subtraction of dates, amounts, leading verbs, relative-time phrases.
9. **Match to user categories** (`:538`) — string similarity, **not** model confidence.

### There is no confidence threshold

The README's "predictions below a confidence threshold surface a New Category Detected prompt" is wrong. `tx.confidence` is **display-only** — rendered in the preview and decremented as a cosmetic penalty after a skipped suggestion (`app.js:1904`, `:1910`).

The only real gate is `matchToUserCategories`'s `matched: bestScore >= 0.51` (`nlp.js:589`) — a **category-name similarity score**. The prompt fires when the predicted class does not resemble any of the user's own category names, regardless of how confident the model was.

Scoring uses hand-tuned magic numbers with no test coverage: substring containment 0.72, keyword-list hit 0.62, shared word >3 chars 0.60, shared word >2 chars 0.55, raw-text word overlap 0.68, raw-text substring 0.60, plus a +0.05 bonus so the raw-text signal can override a misprediction (`:563`).

---

## Integration with `app.js`

Preloaded at boot (`app.js:137`). Wired at `:1915`, toggled via `localStorage.nlpEnabled`. Two near-duplicate entry points: `doNlpParse` (`:1988`, main bar) and `doSheetNlpParse` (`:2127`, add-tx sheet) — ~60 lines of duplicated logic each.

Flow: parse → filter `amount > 0` → `matchToUserCategories` per transaction → matched ones adopt the user's category name; unmatched ones queue for the suggestion modal (`_processCatSuggestionQueue`, `:1880`), deduped by suggested name → single result prefills the sheet, multiple results render a preview with "Log all".

### Does a new category become usable for future predictions?

**It is a separate lookup, not a model update.** `model.json` is immutable at runtime — nothing writes to it, and the model predicts only its 29 baked-in classes forever. A new category is appended to the user's `categories` array and persisted; on the next parse the model still predicts one of 29 classes, but the new name is now in `matchToUserCategories`' candidate pool and can be scored against it.

Practical consequence: the new category is reachable only if its **name** shares words or substrings with the input text. A category named "Chai Money" will likely never re-match the input `tea 20`, so the same prompt re-fires on every similar input.

---

## Training pipeline (`finance-nlp/`, gitignored)

Dependencies (from the committed venv): scikit-learn 1.6.1, numpy 2.0.2, scipy 1.13.1, joblib 1.5.3. No `requirements.txt`.

| Script | Input | Output |
|---|---|---|
| `generate_data.py` | hardcoded templates | `training_data.json` |
| `train_model.py` | `training_data.json` | `category_model.pkl` |
| `export_model.py` | `category_model.pkl` | `model.json` |
| `retrain_from_csv.py` | a CSV (positional arg) | both pkl and json, in one pass |
| `parser.py` | the pkl | stdout — a Python reference implementation, unused by the app |

`category_model.pkl` and `model.json` are **in sync** (classes, idf, coef, vocabulary all verified equal).

**The shipped model was produced by `train_model.py` + `export_model.py`, not by `retrain_from_csv.py`** — the pickle carries `max_features=5000` (matching `train_model.py:23`), while `retrain_from_csv.py:118` uses 8000. This contradicts the README.

**`training_data.json` cannot be reproduced from the committed `generate_data.py`.** It holds 14,500 records (29 classes × 500) with no `type` field; `generate_data.py` produces 2,000 records over 15 categories *with* a `type` field. The generator that actually produced the training set is not in the repo.

**`transactions_2026-03-15.csv`** holds 132 real rows and is consumed only by `retrain_from_csv.py` — so it contributed **nothing** to the deployed weights.

---

## The "97% accuracy across 15 categories" claim

**Category count: false.** 29 classes, confirmed three ways. The number 15 survives only in the stale `SEMANTIC_GROUPS` map (`nlp.js:326-425`) and a comment.

**Accuracy: unsubstantiated.** Measurement code exists — `classification_report` at `train_model.py:36` and `retrain_from_csv.py:124` — but output goes to stdout and is never persisted. There is no metrics file, log, notebook, test, or CI step recording any number anywhere in the repo. The claim traces to a single commit message (`f4e519a`, 2026-03-16).

**Even if 97% were the printed figure, it would be close to meaningless.** The holdout is a random split of template-generated synthetic text drawn from ~17 fixed templates and fixed per-category keyword lists. Train and test rows are near-duplicates by construction, so the number measures template memorisation, not generalisation to real phrasing. Observed live behaviour is consistent with that: `bought medicines 700` → `Food & Dining` at 21%; `transport 300` → `Food & Dining` at 27%.

---

## Defects

**1 — Tokenisation mismatch with training.** sklearn's default `token_pattern` drops `₹` and all single-character tokens; the shipped vocabulary contains zero `₹` tokens and zero 1-char tokens. But `nlp.js:21` keeps `₹` in its character class, so `₹200` tokenises as the single OOV token `₹200` instead of `200`, shifting the bigram chain. Training templates are full of `₹{amt}`, so this affects a large fraction of real input.

**2 — Amount extraction is far narrower than documented.** Verified by running the regex:

| Input | Extracted | Expected |
|---|---|---|
| `paid 2k for dinner` | **2** | 2000 |
| `spent 1.5 lakh on travel` | **1.5** | 150000 |
| `₹1,00,000 salary` | **1** | 100000 |
| `paid 1234567 for car` | **null** | 1234567 |
| `coffee 80` | 80 | 80 ✓ |

There is **no** lakh/crore/k handling anywhere. The README's "support for Indian number formatting (lakhs, k-suffixes)" is false. Silently wrong by 1000×, and the orphaned suffix pollutes the note (`"k for dinner"`). Numbers over 6 digits are unmatchable entirely, so the whole input is rejected.

**3 — Safari < 16.4 breaks the engine completely.** The amount regex uses a negative lookbehind `(?<![.\d])` (`nlp.js:92`, `:215`, `:245`). Unsupported there, so the regex literal throws at parse time, killing the entire IIFE — `window.NLP` is never defined and the UI reports "AI model not loaded".

**4 — `SEMANTIC_GROUPS` covers only 15 of 29 classes** (`:326-425`). For the 14 uncovered (`Tea`, `Meal`, `Grocery`, `Milk`, `Baba`, …) the keyword branch of `_semanticScore` is a no-op, so a *correct* prediction of `Tea` can only match a user category literally containing "tea".

**5 — Intent detection is brittle.** First-match-wins over 21 words: `paid salary 25000` → expense. `got` is in `INCOME_WORDS` but is also an expense template verb in training, so `got 200 tea` → income. `fee`/`bill`/`cost` flip any income statement mentioning them. `'unknown'` is never returned despite the README.

**6 — Multi-segment date loss.** Each segment re-runs `extractDate`, so segments without their own date token silently get today. `yesterday: tea 20, lunch 150` dates the second item to today.

**7 — Segment splitting damages context.** Strategy 3 slices from the *previous* amount's end, so the leading context word of each item carries no weight. Observed: `food 200 transport 300 shopping 400` → `Meal`, then `Food & Dining` (wrong), then `Shopping`.

**8 — `loadModel` has no `.catch`** (`:12`). One network failure poisons `modelLoading` permanently for the session.

**9 — Performance.** 3.2 MB fetched and `JSON.parse`d; `predict` iterates all 5000 × 29 per call despite the vector being sparse (`:69` skips the multiply, not the loop) — ~145k iterations per segment.

**10 — `parser.py` has already drifted** from `nlp.js` (missing `Baba` in `income_cats`; different "last month" semantics). Two separately-maintained copies of one pipeline.

**11 — `train_model.py:29` passes `multi_class="multinomial"`**, deprecated in sklearn 1.5+ and removed in 1.7. Retraining under a newer sklearn will fail.

---

## README corrections

| README says | Reality |
|---|---|
| 15 categories | **29** |
| ~97% accuracy | **Unsubstantiated** — no artifact anywhere |
| TF-IDF bag-of-words for intent | Intent is a **hardcoded keyword list**, no model |
| "a second classifier" for category | There is **one** classifier total |
| intent ∈ {income, expense, unknown} | `unknown` is **never produced** |
| lakhs and k-suffixes supported | **Not implemented** — `2k` → 2 |
| low confidence triggers the prompt | Triggered by **name similarity < 0.51**, not confidence |
| retrained via `retrain_from_csv.py` | Shipped model came from `train_model.py` + `export_model.py` |
| `retrain_from_csv.py --input X --output Y` | Takes **no flags** — one positional arg, writes `./model.json` |
| trained on hundreds of real transactions | **14,500 synthetic** template rows; the 132 real rows contributed nothing |
