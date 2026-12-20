/* ──────────────────────────────────────────────────────────────────────────
   Shared escaping helpers.  (ROADMAP SEC-1..SEC-5, RC-5)

   Loaded as a classic script before app.js and category-setup.js so BOTH can
   use it. Previously esc() lived only in app.js, which is why the onboarding
   page rendered category names completely unescaped (SEC-4).

   The rule this file exists to enforce: pick the helper that matches the
   CONTEXT you are interpolating into. esc() is an HTML *text* escaper and is
   NOT safe inside an onclick="" / onchange="" attribute — the HTML parser
   decodes entities before the JS parser runs, so &#39; becomes ' again and the
   quote breaks out. That exact mistake shipped at app.js:4767 (SEC-2).

   Contexts:
     esc(s)       → HTML text, and quoted HTML attributes that are NOT JS
     escAttr(s)   → same as esc(); named separately to document intent
     csvCell(s)   → CSV field (quotes + neutralises spreadsheet formulas)
     safeColor(s) → CSS colour; rejects anything that is not a #rrggbb literal

   For JS contexts there is deliberately NO helper: do not build inline
   handlers from user data. Use addEventListener with the value in closure.
   ────────────────────────────────────────────────────────────────────────── */
(function (root) {
  'use strict';

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // Identical output to esc(); exists so call sites document which context
  // they are in, and so attribute handling can diverge later if needed.
  const escAttr = esc;

  /* CSV field. (SEC-5)
     Two separate jobs:
       1. quote + double inner quotes so a comma or quote can't break columns
       2. neutralise formula injection — Excel/Sheets/LibreOffice evaluate a
          cell beginning = + - @ (or tab/CR) as a formula, and quoting does NOT
          prevent that. A leading apostrophe forces text.
     The victim here may be a third party: whoever opens the exported file. */
  function csvCell(v) {
    let s = String(v == null ? '' : v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  }

  /* Category colours are rendered straight into style="" and SVG attributes.
     The colour picker constrains them, but Firestore rules do not — any value
     written via the SDK is rendered raw, and a " terminates the attribute.
     (SEC / XSS-7) */
  function safeColor(c, fallback) {
    return /^#[0-9a-fA-F]{6}$/.test(String(c || '')) ? String(c) : (fallback || '#6b7280');
  }

  root.esc        = esc;
  root.escAttr    = escAttr;
  root.csvCell    = csvCell;
  root.safeColor  = safeColor;
})(window);
