import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createServer } from '../server.js';
import { itemKey } from '../public/items.js';

const auth = { Authorization: 'Basic ' + Buffer.from('calendar:example-password').toString('base64') };
const token = { Authorization: 'Bearer example-token' };
const snapshot = {
  version: 1, generatedAt: '2030-04-03T12:00:00Z',
  sources: { sample: { label: 'Sample calendar', color: 'blue' } },
  events: [{ id: 'one', title: 'Example event', source: 'sample', start: '2030-04-03' }]
};
const completeHeaders = { ...auth, 'X-Calendar-Request': 'complete' };

async function start(t, config = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'calendar-test-'));
  const server = createServer({
    host: '127.0.0.1', directory, password: 'example-password',
    token: 'example-token', demo: false, ...config
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  });
  return (path, options) => fetch(`http://127.0.0.1:${server.address().port}${path}`, options);
}

test('calendar assets and snapshots require optional browser authentication', async t => {
  const request = await start(t);
  assert.equal((await request('/')).status, 401);
  const page = await request('/', { headers: auth });
  assert.equal(page.status, 200);
  assert.match(await page.text(), /<title>Calendar<\/title>/);
  assert.equal((await request('/api/calendar')).status, 401);
  const result = await request('/api/calendar', { headers: auth });
  assert.deepEqual((await result.json()).events, []);
  assert.equal((await request('/.env', { headers: auth })).status, 404);
});

test('snapshot upload is authenticated, validated, and projected to calendar fields', async t => {
  const request = await start(t);
  const put = (data, headers = token) => request('/api/snapshot', {
    method: 'PUT', headers, body: JSON.stringify(data)
  });
  assert.equal((await put(snapshot, auth)).status, 401);
  assert.equal((await put({ ...snapshot, events: [{}] })).status, 400);
  assert.equal((await put({ ...snapshot, events: [{ ...snapshot.events[0], start: '2030-02-31' }] })).status, 400);
  assert.equal((await put({ ...snapshot, events: [snapshot.events[0], snapshot.events[0]] })).status, 400);
  assert.equal((await put({ ...snapshot, extra: 'x'.repeat(2_000_000) })).status, 413);
  assert.equal((await put({ ...snapshot, extra: 'discard me', events: [{ ...snapshot.events[0], extra: 'discard me' }] })).status, 200);
  const calendar = await (await request('/api/calendar', { headers: auth })).json();
  assert.deepEqual(calendar, { ...snapshot, completed: [] });
});

test('marks known occurrences complete locally and preserves completion after refresh', async t => {
  const request = await start(t);
  const put = () => request('/api/snapshot', { method: 'PUT', headers: token, body: JSON.stringify(snapshot) });
  assert.equal((await put()).status, 200);
  const complete = (id, headers = completeHeaders) => request('/api/complete', { method: 'POST', headers, body: JSON.stringify({ id }) });
  const id = itemKey(snapshot.events[0]);
  assert.equal((await complete(id, auth)).status, 403);
  assert.equal((await complete('unknown')).status, 404);
  assert.equal((await complete(id)).status, 200);
  assert.equal((await complete(id)).status, 200);
  assert.equal((await put()).status, 200);
  const calendar = await (await request('/api/calendar', { headers: auth })).json();
  assert.deepEqual(calendar.completed, [id]);
});

test('loopback demo works without browser credentials and public binding requires credentials', async t => {
  const request = await start(t, { demo: true, password: '', token: '' });
  const result = await request('/api/calendar');
  assert.equal(result.status, 200);
  const demo = await result.json();
  assert.equal(demo.demo, true);
  assert.equal(demo.events.length, 4);
  assert.throws(() => createServer({ host: '0.0.0.0', password: '', token: '' }), /before binding beyond loopback/);
});
