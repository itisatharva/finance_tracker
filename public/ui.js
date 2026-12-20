/* ──────────────────────────────────────────────────────────────────────────
   Shared UI primitives.  (ROADMAP UX-1, §6 forms, §9 interaction)

   Loaded as a classic script before app.js and category-setup.js.

   WHY
   The app shipped 13 native alert() calls (plus 4 in onboarding) and one
   confirm(). A native dialog blocks the main thread, cannot be themed, shows
   the origin hostname on iOS, and cannot be dismissed by tapping outside.
   Five of them were FORM VALIDATION, which should never have been a dialog:
   the user dismisses an OS alert, loses sheet focus, and is given no
   indication of WHICH field was wrong.

   This replaces them with two patterns that match the rest of the product:
     toast(msg, opts)        — transient, non-blocking feedback
     fieldError(input, msg)  — inline, attached to the offending control

   Deliberately NOT a component framework. Two functions and a host element.
   ────────────────────────────────────────────────────────────────────────── */
(function (root, doc) {
  'use strict';

  let host = null;
  function ensureHost() {
    if (host && doc.body.contains(host)) return host;
    host = doc.getElementById('__toastHost');
    if (!host) {
      host = doc.createElement('div');
      host.id = '__toastHost';
      host.className = 'toast-host';
      // Announce politely: a toast is supplementary, it must not interrupt
      // whatever the screen reader is currently reading.
      host.setAttribute('role', 'status');
      host.setAttribute('aria-live', 'polite');
      doc.body.appendChild(host);
    }
    return host;
  }

  /* toast(message, { variant, duration, action })
       variant  'info' | 'success' | 'error'   (default 'info')
       duration ms; 0 keeps it until dismissed. Errors default to sticky,
                because the previous alert() was blocking and a 3s auto-hide
                would be a downgrade for something the user must read.
       action   { label, onClick } — e.g. Retry */
  function toast(message, opts) {
    const o = opts || {};
    const variant = o.variant || 'info';
    const duration = o.duration != null ? o.duration
                   : (variant === 'error' ? 0 : 3200);

    const el = doc.createElement('div');
    el.className = 'toast ' + variant;

    const msg = doc.createElement('span');
    msg.className = 'toast-msg';
    msg.textContent = String(message == null ? '' : message);  // textContent: never innerHTML
    el.appendChild(msg);

    if (o.action && typeof o.action.onClick === 'function') {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'btn-sm';
      btn.textContent = o.action.label || 'Retry';
      btn.addEventListener('click', () => { dismiss(); o.action.onClick(); });
      el.appendChild(btn);
    }

    const close = doc.createElement('button');
    close.type = 'button';
    close.className = 'toast-close';
    close.setAttribute('aria-label', 'Dismiss');
    close.textContent = '×';
    close.addEventListener('click', () => dismiss());
    el.appendChild(close);

    let timer = null;
    function dismiss() {
      if (timer) { clearTimeout(timer); timer = null; }
      el.classList.remove('show');
      setTimeout(() => el.remove(), 200);
    }

    ensureHost().appendChild(el);
    requestAnimationFrame(() => el.classList.add('show'));
    if (duration > 0) timer = setTimeout(dismiss, duration);

    return { dismiss };
  }

  /* fieldError(input, message)
     Attaches a message to a specific control and wires it up for assistive
     tech: aria-invalid + aria-describedby, so a screen reader announces the
     error when focus lands on the field. The app previously had ZERO
     aria-describedby and ZERO aria-invalid.
     Passing a falsy message clears the error. */
  function fieldError(input, message) {
    const el = typeof input === 'string' ? doc.getElementById(input) : input;
    if (!el) return;
    const id = (el.id || 'f' + Math.random().toString(36).slice(2, 7)) + '__err';
    let note = doc.getElementById(id);

    if (!message) {
      el.classList.remove('is-invalid');
      el.removeAttribute('aria-invalid');
      el.removeAttribute('aria-describedby');
      if (note) note.remove();
      return;
    }

    if (!note) {
      note = doc.createElement('span');
      note.id = id;
      note.className = 'field-error';
      (el.closest('.field') || el.parentNode).appendChild(note);
    }
    note.textContent = message;
    el.classList.add('is-invalid');
    el.setAttribute('aria-invalid', 'true');
    el.setAttribute('aria-describedby', id);

    // Clear as soon as the user starts correcting it.
    const clear = () => fieldError(el, null);
    el.addEventListener('input', clear, { once: true });
    el.addEventListener('change', clear, { once: true });
  }

  function clearFieldErrors(scope) {
    const r = scope || doc;
    r.querySelectorAll('.field-error').forEach(n => n.remove());
    r.querySelectorAll('.is-invalid').forEach(n => {
      n.classList.remove('is-invalid');
      n.removeAttribute('aria-invalid');
      n.removeAttribute('aria-describedby');
    });
  }

  root.toast = toast;
  root.fieldError = fieldError;
  root.clearFieldErrors = clearFieldErrors;
})(typeof window !== 'undefined' ? window : globalThis,
   typeof document !== 'undefined' ? document : null);
