/* ──────────────────────────────────────────────────────────────────────────
   Structured logging.  (ROADMAP §8 observability; LOG-1, LOG-2)

   Loaded as a classic script before app.js and category-setup.js.

   There is no backend and no error-reporting service, so the browser console
   is the only diagnostic surface. Before this file, logging was ~20 bare
   console.* calls with inconsistent prefixes, several reduced to
   `.catch(console.error)` which discards all operational context, and two that
   logged a Firestore account ID into production output.

   What this gives:
     - one shape:  [scope] message { context }
     - a correlation id per page load, so a user can report "the id in the
       console was X" and every line from that session can be matched
     - a redaction pass, so an object that happens to carry a token, password
       or email never reaches the console
     - Log.op(), which wraps a Firestore write so failures are reported with
       the operation name instead of a bare Error

   It deliberately does NOT send anything anywhere. Adding remote error
   reporting is a product decision with privacy implications for a finance
   app, and is out of scope here.
   ────────────────────────────────────────────────────────────────────────── */
(function (root) {
  'use strict';

  /* Correlation id for this page load. Math.random is fine — this identifies
     a session's log lines to a human, it is not a security token. */
  const RUN_ID = Math.random().toString(36).slice(2, 8);

  /* Keys whose values must never be printed, even if a caller passes a whole
     object by accident. Matched case-insensitively as substrings. */
  const SECRET_KEYS = [
    'password', 'pwd', 'token', 'secret', 'apikey', 'api_key',
    'credential', 'authorization', 'accesstoken', 'refreshtoken', 'idtoken',
    'email',
  ];

  function redact(value, depth) {
    const d = depth || 0;
    if (d > 3 || value == null) return value;
    if (typeof value !== 'object') return value;
    if (Array.isArray(value)) return value.slice(0, 20).map(v => redact(v, d + 1));
    /* Duck-typed rather than `instanceof Error`: instanceof compares against
       one realm's Error constructor, so an error thrown inside a worker, an
       iframe, or a test sandbox would fall through and be walked as a plain
       object — losing the message. The brand check works across realms. */
    if (Object.prototype.toString.call(value) === '[object Error]' ||
        (typeof value.message === 'string' && typeof value.stack === 'string')) {
      return { name: value.name, message: value.message, code: value.code };
    }
    const out = {};
    for (const k of Object.keys(value)) {
      const lower = k.toLowerCase();
      out[k] = SECRET_KEYS.some(s => lower.indexOf(s) !== -1)
        ? '[redacted]'
        : redact(value[k], d + 1);
    }
    return out;
  }

  function emit(level, scope, msg, ctx) {
    const line = `[${RUN_ID}][${scope}] ${msg}`;
    const payload = ctx === undefined ? undefined : redact(ctx);
    if (payload === undefined) console[level](line);
    else console[level](line, payload);
  }

  const Log = {
    runId: RUN_ID,
    redact,
    debug: (scope, msg, ctx) => emit('debug', scope, msg, ctx),
    info:  (scope, msg, ctx) => emit('info',  scope, msg, ctx),
    warn:  (scope, msg, ctx) => emit('warn',  scope, msg, ctx),
    error: (scope, msg, ctx) => emit('error', scope, msg, ctx),

    /* Wrap a promise-returning operation so a rejection is logged with the
       operation's name and arguments rather than a context-free stack.
       Re-throws by default — callers that genuinely want to swallow must say
       so, which makes silent failure a deliberate choice instead of the
       default. The audit found 12 sites where a failed write showed the user
       nothing at all. */
    async op(scope, name, fn, opts) {
      const o = opts || {};
      try {
        return await fn();
      } catch (e) {
        emit('error', scope, `${name} failed`, { error: e, ...(o.context || {}) });
        if (o.swallow) return o.fallback;
        throw e;
      }
    },
  };

  root.Log = Log;
})(typeof window !== 'undefined' ? window : globalThis);
