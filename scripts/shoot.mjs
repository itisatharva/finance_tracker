#!/usr/bin/env node
/**
 * Minimal Chrome DevTools Protocol driver for visual QA.
 *
 * Uses Node 22's built-in WebSocket, so it adds NO dependency to the project —
 * which matters here, because the zero-dependency decision (AD-3) is
 * deliberate and Phase 5's rules forbid pulling in UI libraries.
 *
 * Drives a headless Brave (Chromium) instance started on --remote-debugging-port
 * with a throwaway --user-data-dir, so the developer's real profile, cookies and
 * extensions are never touched.
 *
 * Usage:
 *   node scripts/shoot.mjs <url> <outfile.png> [width] [height] [--full]
 */
const [, , url, out, w = '1280', h = '800', ...flags] = process.argv;
if (!url || !out) {
  console.error('usage: shoot.mjs <url> <out.png> [width] [height] [--full]');
  process.exit(1);
}
const FULL = flags.includes('--full');
const WIDTH = Number(w), HEIGHT = Number(h);

const res = await fetch('http://127.0.0.1:9222/json/new?' + encodeURIComponent('about:blank'), { method: 'PUT' })
  .catch(() => fetch('http://127.0.0.1:9222/json/new?' + encodeURIComponent('about:blank')));
const target = await res.json();
const ws = new WebSocket(target.webSocketDebuggerUrl);

let id = 0;
const pending = new Map();
const events = [];

const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const msgId = ++id;
    pending.set(msgId, { resolve, reject });
    ws.send(JSON.stringify({ id: msgId, method, params }));
  });

ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
  } else if (msg.method) {
    events.push(msg);
  }
});

await new Promise((r) => ws.addEventListener('open', r, { once: true }));

await send('Page.enable');
await send('Runtime.enable');
await send('Log.enable');
await send('Emulation.setDeviceMetricsOverride', {
  width: WIDTH, height: HEIGHT, deviceScaleFactor: 2,
  mobile: WIDTH < 769,
});

await send('Page.navigate', { url });

// Wait for load, then settle for late paint (fonts, deferred modules).
await new Promise((resolve) => {
  const t = setTimeout(resolve, 9000);
  const iv = setInterval(() => {
    if (events.some((e) => e.method === 'Page.loadEventFired')) {
      clearInterval(iv); clearTimeout(t); setTimeout(resolve, 2200);
    }
  }, 120);
});

// Report anything the page complained about — a console error is as much a
// finding as a visual one.
const problems = events
  .filter((e) => e.method === 'Log.entryAdded' && ['error', 'warning'].includes(e.params.entry.level))
  .map((e) => `${e.params.entry.level}: ${e.params.entry.text}`.slice(0, 160));

// Measure horizontal overflow — the single most common responsive defect, and
// one a screenshot alone can hide.
const metrics = await send('Runtime.evaluate', {
  returnByValue: true,
  expression: `(() => {
    const de = document.documentElement;
    const over = [...document.querySelectorAll('body *')]
      .filter(el => el.getBoundingClientRect().right > de.clientWidth + 1)
      .slice(0, 6)
      .map(el => (el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') +
                 (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\\s+/)[0] : '')));
    return {
      title: document.title,
      url: location.href,
      scrollW: de.scrollWidth,
      clientW: de.clientWidth,
      hOverflow: de.scrollWidth > de.clientWidth + 1,
      overflowing: over,
      theme: de.getAttribute('data-theme'),
      visibleText: (document.body.innerText || '').trim().slice(0, 120).replace(/\\s+/g, ' '),
    };
  })()`,
});

const shot = await send('Page.captureScreenshot', {
  format: 'png',
  captureBeyondViewport: FULL,
});
const { writeFileSync } = await import('node:fs');
writeFileSync(out, Buffer.from(shot.data, 'base64'));

const m = metrics.result.value;
console.log(JSON.stringify({ out, viewport: `${WIDTH}x${HEIGHT}`, ...m, problems }, null, 2));

await send('Page.close').catch(() => {});
ws.close();
process.exit(0);
