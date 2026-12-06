import assert from 'node:assert/strict';
import test from 'node:test';
import { calendarDays, dateKey, itemKey } from '../public/items.js';
import { demoSnapshot } from '../examples/demo.js';

test('all-day periods use exclusive end dates', () => {
  const event = { start: '2030-04-03', end: '2030-04-05' };
  const days = calendarDays([event], '2030-04-03', 'three', 'Pacific/Auckland');
  assert.deepEqual(days.map(day => day.key), ['2030-04-03', '2030-04-04', '2030-04-05']);
  assert.deepEqual(days.map(day => day.items.length), [1, 1, 0]);
});

test('timed events appear on each display-zone day they touch', () => {
  const event = { start: '2030-04-04T13:30:00Z', end: '2030-04-04T14:30:00Z' };
  const zone = 'Pacific/Honolulu';
  assert.equal(dateKey(event.start, zone), '2030-04-04');
  assert.deepEqual(calendarDays([event], '2030-04-04', 'three', zone).map(day => day.items.length), [1, 0, 0]);
  assert.deepEqual(calendarDays([event], '2030-04-04', 'three', 'Pacific/Auckland').map(day => day.items.length), [0, 1, 0]);

  const overnight = { start: '2030-04-03T23:30:00Z', end: '2030-04-04T01:00:00Z' };
  assert.deepEqual(calendarDays([overnight], '2030-04-03', 'three', 'UTC').map(day => day.items.length), [1, 1, 0]);
});

test('week starts on Sunday and month handles leap years', () => {
  assert.equal(calendarDays([], '2032-02-27', 'week', 'UTC')[0].key, '2032-02-22');
  assert.equal(calendarDays([], '2032-02-27', 'month', 'UTC').length, 29);
});

test('occurrences from one source keep independent completion state', () => {
  const item = { source: 'samples', id: 'series', start: '2030-04-03' };
  assert.notEqual(itemKey(item), itemKey({ ...item, start: '2030-04-10' }));
  assert.notEqual(itemKey(item), itemKey({ ...item, source: 'another_source' }));
});

test('demo is generated for the current civil date using invented events', () => {
  const snapshot = demoSnapshot(new Date('2030-04-03T01:00:00Z'), 'Pacific/Honolulu');
  assert.equal(snapshot.demo, true);
  assert.equal(snapshot.events[0].start, '2030-04-02');
  assert.match(snapshot.events[0].title, /example/);
});
