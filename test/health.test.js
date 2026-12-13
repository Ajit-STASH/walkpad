import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SHORTCUT_NAME, localStamp, walkPayload, shortcutUrl, worthSaving } from '../health.js';

const start = new Date(2026, 11, 13, 11, 5, 31); // local time
const end = new Date(2026, 11, 13, 11, 35, 2);

test('localStamp is local wall-clock time Shortcuts can read', () => {
  assert.equal(localStamp(start), '2026-12-13 11:05:31');
});

test('walkPayload carries start, end, minutes and km only', () => {
  assert.deepEqual(walkPayload({ start, end, durationS: 1771, distanceKm: 1.4567 }), {
    start: '2026-12-13 11:05:31',
    end: '2026-12-13 11:35:02',
    minutes: 29.5,
    km: 1.457,
  });
});

test('walkPayload never sends a blank distance (Log Workout fails on blank)', () => {
  assert.equal(walkPayload({ start, end, durationS: 600, distanceKm: undefined }).km, 0);
});

test('shortcutUrl uses the documented run-shortcut scheme', () => {
  const url = shortcutUrl({ start, end, durationS: 1771, distanceKm: 1.4567 });
  const u = new URL(url);
  assert.equal(u.protocol, 'shortcuts:');
  assert.equal(u.host, 'run-shortcut');
  assert.equal(u.searchParams.get('name'), SHORTCUT_NAME);
  assert.equal(u.searchParams.get('input'), 'text');
  assert.deepEqual(JSON.parse(u.searchParams.get('text')), walkPayload({ start, end, durationS: 1771, distanceKm: 1.4567 }));
  assert.equal(SHORTCUT_NAME, 'Walkpad to Health');
  assert.equal(url.includes('+'), false);
  assert.match(url, /name=Walkpad%20to%20Health&/);
});

test('worthSaving ignores walks under a minute', () => {
  assert.equal(worthSaving(59), false);
  assert.equal(worthSaving(60), true);
  assert.equal(worthSaving(undefined), false);
});
