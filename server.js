import http from 'node:http';
import { readFile, mkdir, writeFile, rename, rm } from 'node:fs/promises';
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { itemKey } from './public/items.js';
import { demoSnapshot } from './examples/demo.js';

const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/items.js', ['items.js', 'text/javascript; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
  ['/calendar-icon.svg', ['calendar-icon.svg', 'image/svg+xml']]
]);
const loopback = new Set(['127.0.0.1', '::1', 'localhost']);
const emptySnapshot = { version: 1, generatedAt: null, events: [], sources: {} };
const record = value => value && typeof value === 'object' && !Array.isArray(value);
const string = (value, length) => typeof value === 'string' && value.length > 0 && value.length <= length;
const civilDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const instant = value => typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) &&
  civilDate(value.slice(0, 10)) && Number.isFinite(Date.parse(value));

function validSnapshot(snapshot) {
  if (snapshot?.version !== 1 || !instant(snapshot.generatedAt) ||
      !record(snapshot.sources) || !Array.isArray(snapshot.events)) return false;
  if (!Object.entries(snapshot.sources).every(([key, source]) =>
    /^[a-zA-Z0-9_-]{1,80}$/.test(key) && record(source) && string(source.label, 100) &&
    (source.color === undefined || ['blue', 'orange'].includes(source.color)) &&
    (source.status === undefined || ['ok', 'partial', 'error'].includes(source.status)) &&
    ((source.rangeStart === undefined && source.rangeEnd === undefined) ||
      (civilDate(source.rangeStart) && civilDate(source.rangeEnd) && source.rangeStart < source.rangeEnd)))) return false;

  const ids = new Set();
  return snapshot.events.every(event => {
    if (!record(event) || !string(event.source, 80) || !Object.hasOwn(snapshot.sources, event.source) ||
        !string(event.id, 256) || !string(event.title, 512) ||
        (event.location !== undefined && !string(event.location, 512)) ||
        (event.url !== undefined && !string(event.url, 2048)) ||
        (event.allDay !== undefined && typeof event.allDay !== 'boolean')) return false;
    const allDay = event.allDay ?? civilDate(event.start);
    const validTime = allDay ? civilDate : instant;
    if (!validTime(event.start) || (event.end !== undefined &&
        (!validTime(event.end) || Date.parse(event.end) <= Date.parse(event.start)))) return false;

    const key = itemKey(event);
    if (ids.has(key)) return false;
    ids.add(key);
    return true;
  });
}

function equal(a, b) {
  const digest = value => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(a || ''), digest(b || ''));
}

async function body(req, limit) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    if (bytes > limit) {
      req.resume();
      return { status: 413, error: 'request too large' };
    }
    chunks.push(chunk);
  }
  try {
    return { value: JSON.parse(Buffer.concat(chunks).toString('utf8')) };
  } catch {
    return { status: 400, error: 'invalid JSON' };
  }
}

export function createServer(config = {}) {
  const host = config.host ?? process.env.HOST ?? '127.0.0.1';
  const password = config.password ?? process.env.CALENDAR_PASSWORD ?? '';
  const token = config.token ?? process.env.CALENDAR_SYNC_TOKEN ?? '';
  const demo = config.demo ?? (process.env.CALENDAR_DEMO === undefined ? loopback.has(host) : process.env.CALENDAR_DEMO === '1');
  const directory = config.directory ?? process.env.CALENDAR_DATA_DIR ?? fileURLToPath(new URL('./.calendar-data/', import.meta.url));
  const timeZone = config.timeZone ?? process.env.CALENDAR_TIME_ZONE ?? (demo ? 'UTC' : undefined);
  if (timeZone) new Intl.DateTimeFormat('en', { timeZone });
  if (!loopback.has(host) && (!password || !token)) {
    throw new Error('Set CALENDAR_PASSWORD and CALENDAR_SYNC_TOKEN before binding beyond loopback');
  }
  const auth = 'Basic ' + Buffer.from(`calendar:${password}`).toString('base64');

  async function readJson(name, fallback) {
    try {
      return JSON.parse(await readFile(`${directory}/${name}.json`, 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') return fallback;
      throw error;
    }
  }

  async function saveJson(name, data) {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const temp = `${directory}/${name}-${randomUUID()}.tmp`;
    try {
      await writeFile(temp, JSON.stringify(data), { mode: 0o600 });
      await rename(temp, `${directory}/${name}.json`);
    } finally {
      await rm(temp, { force: true });
    }
  }

  let writing = Promise.resolve();
  function serialize(task) {
    const result = writing.then(task);
    writing = result.catch(() => {});
    return result;
  }

  async function visibleSnapshot() {
    const stored = await readJson('snapshot', null);
    if (stored) return stored;
    return demo ? demoSnapshot(new Date(), timeZone) : emptySnapshot;
  }

  return http.createServer(async (req, res) => {
    const path = req.url?.split('?')[0];
    const send = (status, value) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(value));
    };
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");

    const upload = path === '/api/snapshot' && req.method === 'PUT';
    if (upload) {
      if (!token || !equal(req.headers.authorization, `Bearer ${token}`)) return send(401, { error: 'unauthorized' });
    } else if (password && !equal(req.headers.authorization, auth)) {
      res.setHeader('WWW-Authenticate', 'Basic realm="Calendar", charset="UTF-8"');
      return send(401, { error: 'sign in to Calendar' });
    }

    try {
      if (upload) {
        const parsed = await body(req, 2_000_000);
        if (parsed.error) return send(parsed.status, { error: parsed.error });
        if (!validSnapshot(parsed.value)) return send(400, { error: 'invalid snapshot' });
        const { version, generatedAt, sources, events } = parsed.value;
        const snapshot = {
          version,
          generatedAt,
          sources: Object.fromEntries(Object.entries(sources).map(([key, source]) => {
            const { label, color, status, rangeStart, rangeEnd } = source;
            return [key, { label, color, status, rangeStart, rangeEnd }];
          })),
          events: events.map(({ id, title, source, start, end, allDay, location, url }) =>
            ({ id, title, source, start, end, allDay, location, url }))
        };
        await serialize(() => saveJson('snapshot', snapshot));
        return send(200, { ok: true });
      }
      if (path === '/api/calendar' && req.method === 'GET') {
        await writing;
        const snapshot = await visibleSnapshot();
        const done = new Set(await readJson('completed', []));
        const completed = snapshot.events.map(itemKey).filter(id => done.has(id));
        return send(200, { ...snapshot, timeZone, completed });
      }
      if (path === '/api/complete' && req.method === 'POST') {
        if (req.headers['x-calendar-request'] !== 'complete') return send(403, { error: 'invalid request' });
        const parsed = await body(req, 8192);
        if (parsed.error) return send(parsed.status, { error: parsed.error });
        const id = parsed.value?.id;
        if (!string(id, 4096)) return send(400, { error: 'invalid item' });
        const exists = await serialize(async () => {
          const snapshot = await visibleSnapshot();
          if (!snapshot.events.some(item => itemKey(item) === id)) return false;
          const completed = new Set(await readJson('completed', []));
          completed.add(id);
          await saveJson('completed', [...completed]);
          return true;
        });
        return exists ? send(200, { ok: true }) : send(404, { error: 'unknown item' });
      }
      const asset = assets.get(path);
      if (req.method !== 'GET' || !asset) return send(404, { error: 'not found' });
      const file = await readFile(new URL(`./public/${asset[0]}`, import.meta.url));
      res.writeHead(200, { 'Content-Type': asset[1] });
      res.end(file);
    } catch {
      send(500, { error: 'could not read or save calendar data' });
    }
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const host = process.env.HOST ?? '127.0.0.1';
  const port = Number(process.env.PORT ?? 3000);
  const server = createServer({ host });
  server.listen(port, host, () => {
    const displayHost = host.includes(':') ? `[${host}]` : host;
    console.log(`Calendar is listening on http://${displayHost}:${server.address().port}`);
  });
}
