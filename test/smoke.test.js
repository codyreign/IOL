import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { createServer } from '../server.js';

async function start(t, server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return 'http://127.0.0.1:' + server.address().port;
}
const param = (target) => '?url=' + encodeURIComponent(target);

test('fictional sample works with no model, and stays inside IOL', async (t) => {
  const root = await start(t, createServer({ fixtureMode: true }));
  assert.match(await (await fetch(root)).text(), /Try the built-in fictional field station/);
  const resp = await fetch(root + '/page' + param('https://field-station.example/'));
  assert.equal(resp.status, 200);
  assert.match(resp.headers.get('Content-Security-Policy'), /default-src 'none'/);
  const html = await resp.text();
  assert.match(html, /Fictional demo/);
  const link = html.match(/href="([^"]+)"[^>]*>Open the fictional field guide/)[1];
  assert.match(await (await fetch(root + link)).text(), /Eastern hemlock/);
  assert.equal((await fetch(root + '/navigate' + param('https://example.com/'))).status, 404);
});

test('mock generation, content rendering, and cache reuse', async (t) => {
  let calls = 0;
  const mock = http.createServer((req, res) => {
    calls++;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ message: { content: JSON.stringify({
      title: 'Example <notice>', sections: [{ heading: 'Section', text: '5 < 6 & 7 > 6' }],
      links: [{ label: 'About', url: '/about' }, { label: 'Discarded', url: 'mailto:example@example.com' }],
    }) } }));
  });
  const backend = await start(t, mock);
  const cacheDir = await fs.mkdtemp(path.join(os.tmpdir(), 'iol-test-'));
  t.after(() => fs.rm(cacheDir, { recursive: true, force: true }));
  const root = await start(t, createServer({ ollama: backend, cacheDir }));
  const query = param('https://example.com');
  const init = { method: 'POST', headers: { 'X-IOL-Request': 'generate' } };
  const loading = await fetch(root + '/navigate' + query);
  assert.match(await loading.text(), /role="status"/);
  assert.equal((await fetch(root + '/generate' + query, init)).status, 200);
  assert.equal((await fetch(root + '/generate' + query, init)).status, 200);
  assert.equal(calls, 1);
  const doc = await (await fetch(root + '/page' + query)).text();
  assert.match(doc, /AI-generated simulation/);
  assert.match(doc, /Example &lt;notice&gt;/);
  assert.match(doc, /\/navigate\?url=https%3A%2F%2Fexample.com%2Fabout/);
  assert.doesNotMatch(doc, /Discarded/);
});

test('invalid addresses and unsupported generation requests are rejected', async (t) => {
  assert.throws(() => createServer({ ollama: 'https://example.com/' }), /loopback/);
  const root = await start(t, createServer());
  for (const query of [param('file:///docs/sample.html'), param('https://guest@example.com'), '?url=foo&url=bar'])
    assert.equal((await fetch(root + '/navigate' + query)).status, 400);
  const endpoint = root + '/generate' + param('https://example.com/');
  assert.equal((await fetch(endpoint)).status, 404);
  assert.equal((await fetch(endpoint, { method: 'POST' })).status, 403);
});
