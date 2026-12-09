import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const HOST = '127.0.0.1';
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);
const loopback = new Set(['127.0.0.1', 'localhost', '[::1]']);
const demo = {
  title: 'Pine Ridge Field Station',
  summary: 'A fictional research station in the White Mountains.',
  sections: [
    { heading: 'Trail conditions', text: 'The north trail is open. Bring a map and a layer for the ridge.' },
    { heading: 'Station hours', text: 'The fictional visitor desk opens at 9 a.m.' },
  ],
  links: [{ label: 'Open the fictional field guide', url: '/field-guide' }],
};
const guide = {
  title: 'Pine Ridge Field Guide',
  summary: 'A fictional guide to the plants around the station.',
  sections: [{ heading: 'Eastern hemlock', text: 'Look for short, flat needles with pale stripes underneath.' }],
  links: [{ label: 'Back to the station', url: '/' }],
};

function safeUrl(value, base) {
  if (typeof value !== 'string' || !value.trim() || value.length > 2048) throw new Error('Invalid address');
  const input = value.trim();
  // A bare host with a port is not an explicit protocol.
  const withScheme = /^[\w.-]+:\d+(?:[/?#]|$)/.test(input) ? 'https://' + input :
    /^[a-z][a-z\d+.-]*:/i.test(input) || base ? input : 'https://' + input;
  const url = new URL(withScheme, base);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Invalid address');
  url.hash = '';
  return url.href;
}

function parsePage(value) {
  const string = (v, limit) => typeof v === 'string' ? v.trim().slice(0, limit) : '';
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Model returned an invalid page');
  const title = string(value.title, 120);
  const sections = (Array.isArray(value.sections) ? value.sections : []).slice(0, 10).map((s) => ({
    heading: string(s?.heading, 120), text: string(s?.text, 2400),
  })).filter((s) => s.heading && s.text);
  if (!title || sections.length === 0) throw new Error('Model returned an incomplete page');
  const links = (Array.isArray(value.links) ? value.links : []).slice(0, 12).map((l) => ({
    label: string(l?.label, 120), url: string(l?.url, 2048),
  })).filter((l) => l.label && l.url);
  return { title, summary: string(value.summary, 500), sections, links };
}

function page(title, content) {
  return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>' + escapeHtml(title) + ' | Internet Offline</title><link rel="stylesheet" href="/style.css">' +
    '<main><header><a href="/">Internet Offline</a></header>' + content + '</main></html>';
}
function render(pageData, url, fixtureMode) {
  const sections = pageData.sections.map((s) => '<section><h2>' + escapeHtml(s.heading) + '</h2><p>' + escapeHtml(s.text) + '</p></section>').join('');
  const links = pageData.links.flatMap((l) => {
    try {
      const target = safeUrl(l.url, url);
      return ['<li><a href="/navigate?url=' + encodeURIComponent(target).replaceAll("'", '%27') + '">' + escapeHtml(l.label) + '</a></li>'];
    } catch { return []; }
  }).join('');
  return page(pageData.title,
    '<div class="notice"><strong>' + (fixtureMode ? 'Fictional demo' : 'AI-generated simulation') +
    '</strong> · Not the original website. Do not enter private information.</div>' +
    '<p class="address">' + escapeHtml(url) + '</p><h1>' + escapeHtml(pageData.title) + '</h1>' +
    (pageData.summary ? '<p>' + escapeHtml(pageData.summary) + '</p>' : '') + sections +
    (links ? '<nav aria-label="Explore the simulation"><ul>' + links + '</ul></nav>' : ''));
}

const STYLES = 'html{color-scheme:light}body{margin:0;background:#f8f5ef;color:#26251f;font:1rem/1.6 system-ui,sans-serif}main{max-width:47rem;margin:auto;padding:1.5rem}header{margin-bottom:2rem;border-bottom:1px solid #ccc;padding-bottom:.6rem}a{color:#194c6a}h1,h2{line-height:1.2}p{white-space:pre-line}label{display:block;font-weight:650}form{display:grid;gap:.65rem;justify-items:start}input{width:min(100%,31rem);box-sizing:border-box;font:inherit;padding:.55rem}button{background:#184e51;color:#fff;font:inherit;padding:.55rem 1rem;border:0;border-radius:.2rem}button:focus-visible,a:focus-visible,input:focus-visible{outline:3px solid #945800;outline-offset:3px}.notice{background:#f4e7c1;border-left:4px solid #845c15;padding:.65rem .85rem}.address{overflow-wrap:anywhere;color:#575045}';
const LOADER = "const state = document.getElementById('status'); const params = new URLSearchParams(location.search); const url = params.get('url'); async function run() { try { const resp = await fetch('/generate?' + new URLSearchParams({url}), {method:'POST', headers:{'X-IOL-Request':'generate'}}); if (!resp.ok) throw Error(); location.replace('/page?' + new URLSearchParams({url})); } catch { state.textContent = 'Could not generate this page. Try again or use the sample on the home page.'; } } run();";

function send(res, status, body, type = 'text/html') {
  res.writeHead(status, {
    'Content-Type': type + '; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': 'no-store',
    'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  });
  res.end(body);
}

export function createServer({ model = process.env.OLLAMA_MODEL || 'gpt-oss:20b',
  ollama = process.env.OLLAMA_URL || 'http://127.0.0.1:11434/api/chat',
  cacheDir = process.env.IOL_CACHE_DIR || path.join(ROOT, 'cache'),
  fixtureMode = process.env.IOL_DEMO === '1' } = {}) {
  const backend = new URL(ollama);
  if (!loopback.has(backend.hostname) || !['http:', 'https:'].includes(backend.protocol) ||
      backend.username || backend.password) throw new Error('OLLAMA_URL must use a loopback HTTP(S) address');
  const pending = new Map();
  const location = (url) => path.join(cacheDir, crypto.createHash('sha256').update(JSON.stringify(['iol-structured-v1', backend.href, model, url])).digest('hex') + '.json');
  async function readCache(url) {
    try { return parsePage(JSON.parse(await fs.readFile(location(url), 'utf8'))); } catch { return null; }
  }
  async function generate(url) {
    const cached = await readCache(url);
    if (cached) return;
    if (pending.has(url)) return pending.get(url);
    if (pending.size >= 3) throw new Error('Generation busy');
    const job = (async () => {
      const response = await fetch(backend, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(120000),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model, stream: false, format: 'json',
          messages: [{ role: 'system', content: 'Write a clearly fictional, non-authoritative preview inspired by an address. Do not fetch it. Return only JSON: {"title":"...","summary":"...","sections":[{"heading":"...","text":"..."}],"links":[{"label":"...","url":"..."}]}. Use plain text, no HTML, no forms, and no login instructions.' },
            { role: 'user', content: url }],
        }),
      });
      if (!response.ok) throw new Error('Local model unavailable');
      const responseData = await response.json();
      const result = parsePage(JSON.parse(responseData.message?.content ?? 'null'));
      await fs.mkdir(cacheDir, { recursive: true });
      const temp = location(url) + '.' + crypto.randomUUID() + '.tmp';
      try {
        await fs.writeFile(temp, JSON.stringify(result), { mode: 0o600, flag: 'wx' });
        await fs.rename(temp, location(url));
      } finally { await fs.rm(temp, { force: true }); }
    })();
    pending.set(url, job);
    try { await job; } finally { pending.delete(url); }
  }

  return http.createServer(async (req, res) => {
    if (!/^127\.0\.0\.1(?::\d+)?$/.test(req.headers.host ?? '')) return send(res, 403, 'Open IOL at 127.0.0.1.', 'text/plain');
    let requestUrl;
    try {
      if (!req.url?.startsWith('/') || req.url.startsWith('//')) throw new Error();
      requestUrl = new URL(req.url, 'http://' + HOST);
    } catch { return send(res, 400, 'Invalid request', 'text/plain'); }
    const route = requestUrl.pathname;
    if (req.method === 'GET' && route === '/style.css') return send(res, 200, STYLES, 'text/css');
    if (req.method === 'GET' && route === '/loading.js') return send(res, 200, LOADER, 'text/javascript');
    if (req.method === 'GET' && route === '/') return send(res, 200, page('Home',
      '<h1>Explore a simulated web page</h1><p class="notice">IOL generates fictional previews with a local model. It does not fetch the real website. Never enter credentials or private links.</p>' +
      '<p><a href="/page?url=https%3A%2F%2Ffield-station.example%2F">Try the built-in fictional field station</a> without Ollama.</p>' +
      (fixtureMode ? '<p>Demo mode is enabled. Only the built-in sample is available.</p>' :
        '<form action="/navigate" method="get"><label for="address">Public website address</label><input id="address" name="url" maxlength="2048" placeholder="https://example.com" required><button>Generate simulation</button></form>')));
    if (!['/navigate', '/page', '/generate'].includes(route) ||
      (route === '/generate' ? req.method !== 'POST' : req.method !== 'GET')) return send(res, 404, 'Not found', 'text/plain');

    let url;
    try {
      if (requestUrl.searchParams.getAll('url').length !== 1) throw new Error();
      url = safeUrl(requestUrl.searchParams.get('url'));
    } catch {
      return send(res, 400, page('Invalid address', '<h1>Enter a valid HTTP or HTTPS address</h1><p><a href="/">Try again</a></p>'));
    }

    const isFixture = new URL(url).origin === 'https://field-station.example';
    if (isFixture) return send(res, 200, render(new URL(url).pathname === '/field-guide' ? guide : demo, url, true));
    if (fixtureMode) return send(res, 404, page('Demo only', '<h1>Only the fictional sample is available in demo mode</h1><a href="/">Go home</a>'));
    if (route === '/navigate') return send(res, 200, page('Generating',
      '<h1>Generating your simulation</h1><p class="address">' + escapeHtml(url) + '</p>' +
      '<p id="status" role="status" aria-live="polite">Waiting for the local model…</p><a href="/">Go home</a><script src="/loading.js" defer></script>'));
    if (route === '/generate') {
      if (req.headers['x-iol-request'] !== 'generate' ||
          (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host) ||
          (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')) {
        return send(res, 403, '{"error":"Request not allowed"}', 'application/json');
      }
      try { await generate(url); return send(res, 200, '{"status":"ok"}', 'application/json'); }
      catch { return send(res, 502, '{"error":"Local model could not generate this page"}', 'application/json'); }
    }
    const cached = await readCache(url);
    return cached ? send(res, 200, render(cached, url, false)) : send(res, 404, page('Not generated',
      '<h1>This simulation hasn’t been generated yet</h1><a href="/navigate?url=' + encodeURIComponent(url).replaceAll("'", '%27') + '">Generate it now</a>'));
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000);
  createServer().listen(port, HOST, function () {
    console.log('Internet Offline is running at http://' + HOST + ':' + this.address().port);
  });
}
