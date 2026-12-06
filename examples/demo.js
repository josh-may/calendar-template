import { dateKey } from '../public/items.js';

export function demoSnapshot(now, timeZone = 'UTC') {
  const date = dateKey(now, timeZone);
  const today = new Date(date + 'T00:00:00Z');
  const key = day => day.toISOString().slice(0, 10);
  const offset = days => key(new Date(today.getTime() + days * 86_400_000));
  const month = shift => key(new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + shift, 1)));
  const timed = (id, title, day, start, end) => ({
    id, title, source: 'sample_blue',
    start: offset(day) + 'T' + start + ':00Z',
    end: offset(day) + 'T' + end + ':00Z'
  });
  const range = { rangeStart: month(-2), rangeEnd: month(3), status: 'ok' };
  return {
    version: 1,
    demo: true,
    generatedAt: now.toISOString(),
    sources: {
      sample_blue: { ...range, label: 'Sample blue calendar', color: 'blue' },
      sample_orange: { ...range, label: 'Sample orange calendar', color: 'orange' }
    },
    events: [
      { id: 'sample-all-day', title: 'All-day example', source: 'sample_orange', start: date },
      timed('sample-timed', 'Timed example', 0, '11:00', '12:00'),
      timed('sample-overlap', 'Overlapping example', 0, '11:30', '12:30'),
      { id: 'sample-multiple-days', title: 'Multi-day example', source: 'sample_orange', start: offset(1), end: offset(3) }
    ]
  };
}
