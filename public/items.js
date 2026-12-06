export function itemKey(item) {
  return JSON.stringify([item.source, item.id, item.start]);
}

export function dateKey(value, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(new Date(value));
  const date = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${date.year}-${date.month}-${date.day}`;
}

// Keep civil-date arithmetic separate from the display time zone.
export function calendarDays(events, anchor, view, timeZone) {
  const day = value => dateKey(value, timeZone);
  const first = new Date(`${anchor}T12:00:00Z`);
  let length = 3;
  if (view === 'week') {
    first.setUTCDate(first.getUTCDate() - first.getUTCDay());
    length = 7;
  } else if (view === 'month') {
    first.setUTCDate(1);
    length = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  }
  return Array.from({ length }, (_, index) => {
    const date = new Date(first);
    date.setUTCDate(date.getUTCDate() + index);
    const key = date.toISOString().slice(0, 10);
    const items = events.filter(event => {
      if (!event.start || !Number.isFinite(Date.parse(event.start))) return false;
      if (event.allDay || event.start.length === 10) {
        return event.start.slice(0, 10) <= key && (event.end ? event.end.slice(0, 10) > key : event.start.slice(0, 10) === key);
      }
      const end = event.end ? Date.parse(event.end) : Date.parse(event.start) + 30 * 60_000;
      return day(event.start) <= key && day(end - 1) >= key;
    }).sort((a, b) => Number(b.allDay || b.start.length === 10) - Number(a.allDay || a.start.length === 10) || Date.parse(a.start) - Date.parse(b.start));
    return { key, date, items };
  });
}
