import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../temperature-thermometer-card.js', import.meta.url), 'utf8');

function setup(config = {}, { now = new Date(2026, 5, 15, 12), timeZone } = {}) {
  const classes = new Map();
  let time = now.getTime();
  class Clock extends Date {
    constructor(...args) {
      super(...(args.length ? args : [time]));
    }

    static now() {
      return time;
    }
  }
  runInNewContext(source, {
    window: {},
    console: { info() {}, warn() {} },
    Date: Clock,
    HTMLElement: class {},
    customElements: {
      get: (name) => classes.get(name),
      define: (name, element) => classes.set(name, element),
    },
  });
  const Card = classes.get('temperature-thermometer-card');
  class StatsCard extends Card {
    _build() {
      this._card = {};
      this._statistics = {};
    }

    _applyStatic() {
      this._statistics.hidden = !this._config.show_table || this._config.sections.length === 0;
    }

    _renderReading() {}
    _renderLabels() {}
    _renderTable() {}
  }
  const card = new StatsCard();
  const requests = [];
  function defer(kind, details) {
    return new Promise((resolve, reject) => requests.push({ kind, details, resolve, reject }));
  }
  const hass = {
    config: timeZone ? { time_zone: timeZone } : {},
    states: {},
    callApi: (_, path) => defer('history', path),
    callWS: (message) => defer('statistics', message),
  };
  card.isConnected = true;
  card.setConfig({ entity: 'sensor.first', sections: ['daily'], ...config });
  card.hass = hass;
  return { card, hass, requests, advance: (milliseconds) => { time += milliseconds; } };
}

test('only visible, supported periods are fetched, with one request while pending', async () => {
  const { card, hass, requests } = setup({ show_table: false });
  card.hass = hass;
  assert.equal(requests.length, 0);

  card.setConfig({ entity: 'sensor.first', sections: ['daily', 'daily', 'unsupported'] });
  card.hass = hass;
  card.hass = hass;
  assert.deepEqual(requests.map(({ kind }) => kind), ['history']);

  card.setConfig({ entity: 'sensor.first', sections: [] });
  requests[0].resolve([[{ state: '15' }]]);
  await setImmediate();
  assert.equal(card._stats.daily, undefined);
  assert.equal(requests.length, 1);
});

test('changing entity ignores older responses and keeps only the new sensor values', async () => {
  const { card, requests } = setup();
  card.setConfig({ entity: 'sensor.second', sections: ['daily'] });
  assert.match(requests[1].details, /sensor.second/);
  requests[1].resolve([[{ state: '35' }]]);
  await setImmediate();
  requests[0].resolve([[{ state: '15' }]]);
  await setImmediate();
  assert.equal(card._stats.daily.max, 35);
});

test('history remains available if Recorder fails and retries wait before refreshing', async () => {
  const { card, hass, requests, advance } = setup({ sections: ['daily', 'monthly'] });
  requests.find(({ kind }) => kind === 'history').resolve([[{ state: '' }, { state: 'Infinity' }, { state: '12' }]]);
  requests.find(({ kind }) => kind === 'statistics').reject(new Error('Recorder unavailable'));
  await setImmediate();
  assert.equal(card._stats.daily.min, 12);
  assert.equal(card._stats.monthly, undefined);
  assert.equal(card._statsFailed, true);

  card.hass = hass;
  assert.equal(requests.length, 2);
  advance(30_000);
  card.hass = hass;
  assert.equal(requests.length, 4);
});

test('a calendar rollover refreshes statistics before the configured interval elapses', async () => {
  const { card, hass, requests, advance } = setup({ stats_interval: 86_400 });
  requests[0].resolve([[{ state: '15' }]]);
  await setImmediate();
  advance(12 * 60 * 60 * 1_000);
  card.hass = hass;
  assert.equal(requests.length, 2);
  assert.equal(card._stats.daily, undefined);
});

const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const longSections = { sections: ['monthly', 'yearly'] };

function day(year, month, date, min, max) {
  return {
    start: new Date(year, month, date).getTime(),
    end: new Date(year, month, date + 1).getTime(),
    min, max,
  };
}

test('one Recorder day query and one shared hourly tail give separate month and year extrema', async () => {
  const now = new Date(2026, 9, 25, 16, 45);
  const { card, requests } = setup(longSections, { now, timeZone: localZone });
  assert.deepEqual(requests.map(({ details }) => details.period), ['day', 'hour']);
  const [summary, tail] = requests;
  const today = new Date(2026, 9, 25);
  assert.equal(summary.details.start_time, new Date(2026, 0, 1).toISOString());
  assert.equal(summary.details.end_time, new Date(today.getTime() - 1).toISOString());
  assert.equal(tail.details.start_time, today.toISOString());
  assert.equal(tail.details.end_time, now.toISOString());

  summary.resolve({ 'sensor.first': [
    day(2026, 2, 29, -7, 45),
    day(2026, 8, 30, -10, 40),
    day(2026, 9, 1, 4, 20),
    day(2026, 9, 24, 5, 21),
  ] });
  tail.resolve({ 'sensor.first': [{ min: 2, max: 23 }, { min: null, max: null }] });
  await setImmediate();
  assert.equal(card._stats.monthly.min, 2);
  assert.equal(card._stats.monthly.max, 23);
  assert.equal(card._stats.yearly.min, -10);
  assert.equal(card._stats.yearly.max, 45);
});

test('the first update at midnight only queries complete days', async () => {
  const now = new Date(2028, 11, 31);
  const { card, requests } = setup({ sections: ['yearly'] }, { now, timeZone: localZone });
  assert.deepEqual(requests.map(({ details }) => details.period), ['day']);
  requests[0].resolve({ 'sensor.first': [day(2028, 1, 29, 1, 8)] });
  await setImmediate();
  assert.equal(card._stats.yearly.max, 8);
});

test('a different Recorder time zone keeps the original hourly query boundaries', async () => {
  const timeZone = localZone === 'UTC' ? 'Europe/Prague' : 'UTC';
  const now = new Date(2026, 5, 15, 12);
  const { requests } = setup(longSections, { now, timeZone });
  assert.deepEqual(requests.map(({ details }) => details.period), ['hour', 'hour']);
  assert.equal(requests[0].details.start_time, new Date(2026, 5, 1).toISOString());
  assert.equal(requests[1].details.start_time, new Date(2026, 0, 1).toISOString());
  assert.ok(requests.every(({ details }) => details.end_time === now.toISOString()));
});

test('a daily bucket that crosses a requested boundary falls back to exact hourly ranges', async () => {
  const { card, requests } = setup(longSections, { timeZone: localZone });
  requests[0].resolve({ 'sensor.first': [{
    start: new Date(2026, 4, 31, 23).getTime(), end: new Date(2026, 5, 1, 23).getTime(), min: -99, max: 99,
  }] });
  requests[1].resolve({ 'sensor.first': [{ min: 2, max: 20 }] });
  await setImmediate();
  assert.deepEqual(requests.map(({ details }) => details.period), ['day', 'hour', 'hour', 'hour']);
  requests[2].resolve({ 'sensor.first': [{ min: 2, max: 20 }] });
  requests[3].resolve({ 'sensor.first': [{ min: -3, max: 38 }] });
  await setImmediate();
  assert.equal(card._stats.monthly.max, 20);
  assert.equal(card._stats.yearly.min, -3);
});
