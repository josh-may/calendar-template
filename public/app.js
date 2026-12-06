import { itemKey, calendarDays, dateKey } from './items.js';
const $ = selector => document.querySelector(selector);
async function request(url, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    if (!response.ok) throw Error('Couldn’t load the calendar. Try again.');
    return await response.json();
  } catch (error) {
    if (controller.signal.aborted || error.name === 'AbortError') throw Error('The connection timed out. Try again.');
    if (error instanceof TypeError) throw Error('Couldn’t connect. Check your connection and reload.');
    throw error;
  } finally { clearTimeout(timeout); }
}
let data;
let zone;
let clockFormat;
let completed = new Set();
const text = (tag, className, content) => { const el = document.createElement(tag); el.className = className; el.textContent = content; return el; };
function dayKey(value) { return dateKey(value, zone); }
function time(value) { return new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: 'numeric', minute: '2-digit' }).format(new Date(value)).toLowerCase().replace(':00', '').replace(' ', '').replace('am', 'a').replace('pm', 'p'); }
function link(title, url) { const el = text('a', '', title); try { const parsed = new URL(url); if (parsed.protocol === 'https:') { el.href = parsed.href; el.target = '_blank'; el.rel = 'noopener noreferrer'; } } catch {} return el; }
async function completeItem(item) {
  await request('/api/complete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Calendar-Request': 'complete' },
    body: JSON.stringify({ id: itemKey(item) })
  });
  completed.add(itemKey(item));
  render();
}
const mobileCalendar = globalThis.matchMedia('(max-width: 600px)');
let calendarView = 'three';
let periodAnchor;
let selectedDay;
{
  const controls = document.querySelectorAll('.view-switch button');
  for (const control of controls) control.onclick = () => {
    calendarView = control.dataset.view;
    selectedDay = periodAnchor || dayKey(new Date());
    for (const button of controls) button.setAttribute('aria-pressed', String(button === control));
    if (data) render();
  };
}
if (mobileCalendar) mobileCalendar.addEventListener('change', () => { if (data) render(); });
function showDayEvent(event, when) {
  const dialog = $('#day-detail');
  const content = $('#day-detail-content');
  const title = event.url ? link(event.title, event.url) : document.createTextNode(event.title);
  const heading = text('h2', '', '');
  heading.id = 'detail-title';
  heading.append(title);
  content.replaceChildren(heading, text('p', '', when + ' · ' + (data.sources[event.source]?.label || event.source)));
  if (event.location) content.append(text('p', '', event.location));
  const done = text('button', '', 'Mark done');
  done.onclick = async () => {
    done.disabled = true;
    try { await completeItem(event); dialog.close(); }
    catch (error) { done.disabled = false; content.append(text('p', 'source-warning', error.message)); }
  };
  content.append(done);
  dialog.showModal();
}

function dayMinute(value, key) {
  const date = dayKey(value);
  if (date < key) return 0;
  if (date > key) return 1440;
  const [h, m] = clockFormat.format(new Date(value)).split(':').map(Number);
  return h * 60 + m;
}

const shortWeekday = new Intl.DateTimeFormat('en-US', {timeZone: 'UTC', weekday:'short'});
function dayHeading(day, weekday) {
  if (calendarView === 'week') return shortWeekday.format(day.date) + ' ' + day.date.getUTCDate();
  return day.date.toLocaleDateString('en-US', {timeZone: 'UTC', weekday, month:'short', day:'numeric'});
}

function renderDayMap(container, days) {
  const day = days.find(d => d.key === selectedDay) || days.find(d => d.key === dayKey(new Date())) || days[0];
  selectedDay = day.key;
  const tabs = text('div', 'day-tabs', '');
  for (const d of days) {
    const tab = text('button', '', dayHeading(d, 'short'));
    tab.setAttribute('aria-pressed', String(d === day));
    tab.onclick = () => { selectedDay = d.key; render(); $('#calendar [aria-pressed="true"]').focus(); };
    tabs.append(tab);
  }
  container.append(tabs, text('h2', 'day-heading', day.date.toLocaleDateString('en-US', {timeZone:'UTC', weekday:'long'})));
  renderTimeColumn(container, day, ...hourBounds([day]), 76);
}

function hourBounds(days) {
  const starts = [8], ends = [19];
  const now = new Date();
  if (days.some(day => day.key === dayKey(now))) {
    const hour = dayMinute(now, dayKey(now)) / 60;
    starts.push(Math.floor(hour));
    ends.push(Math.ceil(hour));
  }
  for (const day of days) {
    for (const event of day.items) {
      if (event.allDay || event.start.length === 10) continue;
      const start = dayMinute(event.start, day.key);
      starts.push(Math.floor(start / 60));
      ends.push(Math.ceil(Math.min(1440, event.end ? dayMinute(event.end, day.key) : start + 30) / 60));
    }
  }
  return [Math.min(...starts), Math.max(...ends)];
}

function renderMonth(container, days) {
  const today = dayKey(new Date());
  const dateLabel = (date, options) => date.toLocaleDateString('en-US', {timeZone: 'UTC', ...options});
  const grid = text('div', 'month-grid', '');
  for (const name of ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']) grid.append(text('span', 'month-weekday', name));
  for (const day of days) {
    const cell = text('div', 'month-date', '');
    if (day === days[0]) cell.style.gridColumnStart = day.date.getUTCDay() + 1;
    if (day.key === today) cell.setAttribute('aria-current', 'date');
    cell.setAttribute('role', 'group');
    cell.setAttribute('aria-label', dateLabel(day.date, {dateStyle:'full'}) + ', ' + day.items.length + ' events');
    cell.append(text('span', '', String(day.date.getUTCDate())));
    if (day.items.length) {
      cell.append(text('small', '', day.items[0].title), text('span', 'month-count', String(day.items.length)));
    }
    grid.append(cell);
  }
  container.append(grid);
}

function renderOverview(container, days) {
  const bounds = hourBounds(days);
  const layout = text('div', 'overview-grid ' + calendarView, '');
  for (const day of days) {
    const column = text('section', 'overview-column', '');
    const heading = text('h2', '', dayHeading(day, 'long'));
    if (day.key === dayKey(new Date())) {
      heading.setAttribute('aria-current', 'date');
      if (calendarView !== 'week') heading.append(text('span', 'today-label', 'Today'));
    }
    column.append(heading);
    renderTimeColumn(column, day, ...bounds, 48);
    layout.append(column);
  }
  container.append(layout);
}

function renderTimeColumn(container, day, first, last, scale) {
  const extras = text('div', 'day-extras', '');
  const slots = [];
  for (const event of day.items) {
    const allDay = event.allDay || event.start.length === 10;
    const when = allDay ? 'all day' : time(event.start) + (event.end ? ' – ' + time(event.end) : '');
    const button = text('button', 'day-event ' + (data.sources[event.source]?.color === 'blue' ? 'blue' : 'orange'), '');
    button.append(text('strong', '', event.title), text('small', '', when));
    button.onclick = () => showDayEvent(event, when);
    if (allDay) { extras.append(button); continue; }
    const start = dayMinute(event.start, day.key);
    const end = Math.min(1440, Math.max(start + 1, event.end ? dayMinute(event.end, day.key) : start + 30));
    slots.push({start, end, button});
  }
  container.append(extras);
  const grid = text('div', 'day-grid', '');
  grid.style.height = ((last - first) * scale + 24) + 'px';
  for (let hour = first; hour <= last; hour++) {
    const line = text('div', 'day-hour', (hour % 12 || 12) + (hour % 24 < 12 ? 'am' : 'pm'));
    line.style.top = ((hour - first) * scale) + 'px';
    grid.append(line);
  }
  const lane = text('div', 'day-lane', '');
  // Share the width only among events in the same overlapping group.
  let group = [], ends = [];
  function placeGroup() {
    for (const slot of group) {
      const style = slot.button.style;
      style.left = (100 * slot.col / ends.length) + '%';
      style.width = 'calc(' + (100 / ends.length) + '% - 2px)';
      style.top = ((slot.start / 60 - first) * scale) + 'px';
      style.height = Math.max(24, (slot.end - slot.start) * scale / 60 - 2) + 'px';
      lane.append(slot.button);
    }
    group = []; ends = [];
  }
  for (const slot of slots.sort((a,b) => a.start-b.start)) {
    if (group.length && Math.max(...ends) <= slot.start) placeGroup();
    const free = ends.findIndex(end => end <= slot.start);
    slot.col = free < 0 ? ends.length : free;
    ends[slot.col] = Math.max(slot.end, slot.start + 24 * 60 / scale);
    group.push(slot);
  }
  placeGroup();
  grid.append(lane);
  const now = new Date();
  if (day.key === dayKey(now)) {
    const marker = text('div', 'now-line', '');
    marker.id = 'now-line';
    marker.style.top = ((dayMinute(now, day.key) / 60 - first) * scale) + 'px';
    marker.append(text('span', '', now.toLocaleTimeString('en-US', {timeZone: zone, hour: 'numeric', minute: '2-digit'})));
    grid.append(marker);
  }
  container.append(grid);
}
function renderPeriodControls(days) {
  const first = days[0];
  const last = days.at(-1);
  const format = new Intl.DateTimeFormat('en-US', {timeZone: 'UTC', year:'numeric', month: calendarView === 'month' ? 'long' : 'short',
    ...(calendarView === 'month' ? {} : {day:'numeric'})});
  $('#period-label').textContent = format.formatRange(first.date, last.date);
  const ranges = Object.values(data.sources).filter(source => source.rangeStart && source.rangeEnd);
  const covered = day => ranges.every(source => source.rangeStart <= day.key && day.key < source.rangeEnd);
  for (const [selector, direction] of [['#previous-period', -1], ['#next-period', 1]]) {
    const candidate = new Date(first.date);
    if (calendarView === 'month') candidate.setUTCMonth(candidate.getUTCMonth() + direction);
    else candidate.setUTCDate(candidate.getUTCDate() + direction * days.length);
    const period = calendarDays([], candidate.toISOString().slice(0, 10), calendarView, zone);
    const button = $(selector);
    button.disabled = !covered(period[0]) || !covered(period.at(-1));
    const name = {three:'3 days', week:'week', month:'month'}[calendarView];
    button.setAttribute('aria-label', (direction < 0 ? 'Previous ' : 'Next ') + name);
    button.onclick = () => {
      periodAnchor = candidate.toISOString().slice(0, 10);
      selectedDay = undefined;
      render();
    };
  }
  const today = $('#current-period');
  today.disabled = !periodAnchor && (!selectedDay || selectedDay === dayKey(new Date()));
  today.onclick = () => {
    periodAnchor = undefined;
    selectedDay = dayKey(new Date());
    render();
  };
  if (ranges.length && (!covered(first) || !covered(last))) {
    $('#calendar').append(text('p', 'source-warning', 'Part of this period is outside the saved calendar range.'));
  }
}

function render() {
  const { generatedAt, events, sources, demo } = data;
  const today = generatedAt && dayKey(generatedAt) === dayKey(new Date());
  const imported = generatedAt && new Intl.DateTimeFormat('en-US', {
    timeZone: zone, dateStyle: 'medium', timeStyle: 'short'
  }).format(new Date(generatedAt));
  $('#freshness').textContent = demo ? 'Demo calendar' : imported ? `Updated ${imported} · ${zone}` : 'Waiting for a snapshot';
  const degraded = Object.values(sources).some(source => ['error', 'partial'].includes(source.status));
  const notice = $('#notice');
  notice.hidden = !generatedAt || (today && !degraded);
  if (!notice.hidden) notice.textContent = degraded ? 'Some calendar sources may be incomplete.' : 'Showing the last imported snapshot.';
  const container = $('#calendar');
  container.replaceChildren();
  const visible = events.filter(event => !completed.has(itemKey(event)));
  const days = calendarDays(visible, periodAnchor || dayKey(new Date()), calendarView, zone);
  renderPeriodControls(days);
  if (!days.some(day => day.items.length)) container.append(text('p', 'source-warning', 'No events in this period.'));
  if (calendarView === 'month') renderMonth(container, days);
  else if (mobileCalendar.matches) renderDayMap(container, days);
  else renderOverview(container, days);
}

let loading = false;
async function initialize() {
  if (loading) return;
  loading = true;
  try {
    const initialLoad = !data;
    data = await request('/api/calendar');
    zone = data.timeZone ?? new Intl.DateTimeFormat().resolvedOptions().timeZone;
    clockFormat = new Intl.DateTimeFormat('en-GB', {
      timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    });
    completed = new Set(data.completed);
    render();
    const marker = $('#now-line');
    if (initialLoad && marker && marker.getBoundingClientRect().bottom > window.innerHeight) {
      marker.scrollIntoView({ block: 'center' });
    }
  } catch (error) {
    $('#notice').hidden = false;
    $('#notice').textContent = error.message;
  } finally {
    loading = false;
  }
}
window.addEventListener('online', initialize);
window.addEventListener('pageshow', event => { if (event.persisted) initialize(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') initialize(); });
initialize();
setInterval(() => { if (data) render(); }, 60_000);
