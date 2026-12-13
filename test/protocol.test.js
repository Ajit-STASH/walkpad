import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  VARIANTS, clampSpeed, speedRaw, buildCommand, HEARTBEAT, wrap, parseStatus, toHex,
} from '../protocol.js';

const xor1to20 = (b) => { let x = 0; for (let i = 1; i <= 20; i++) x ^= b[i]; return x; };

test('variants', () => {
  assert.deepEqual(VARIANTS.fba0, { service: 0xfba0, write: 0xfba1, notify: 0xfba2, wrapped: false });
  assert.deepEqual(VARIANTS.ffff, { service: 0xffff, write: 0xff01, notify: 0xff02, wrapped: true });
  assert.deepEqual(VARIANTS.fff0, { service: 0xfff0, write: 0xfff1, notify: 0xfff2, wrapped: true });
});

test('speedRaw avoids float drift', () => {
  assert.equal(speedRaw(2.9 + 0.1), 3000);
  assert.equal(speedRaw(1.1), 1100);
});

test('clampSpeed', () => {
  assert.equal(clampSpeed(0.4), 1);
  assert.equal(clampSpeed(7), 6);
  assert.equal(clampSpeed(2.94), 2.9);
  assert.equal(clampSpeed(NaN), 1);
});

test('start command matches hand-derived bytes', () => {
  const b = buildCommand({ cmd: 'start', kmh: 1.1 });
  assert.equal(b.length, 23);
  const expected = [0x6a, 0x17, 0, 0, 0, 0, 0x04, 0x4c, 0x01, 0x00, 0x50, 0x00, 0x04,
    0, 0, 0, 0, 0, 0, 0, 0];
  assert.deepEqual([...b.slice(0, 21)], expected);
  assert.equal(b[21], xor1to20(b));
  assert.equal(b[22], 0x43);
});

test('set command uses ramp 5', () => {
  const b = buildCommand({ cmd: 'set', kmh: 3 });
  assert.equal(b[8], 5);
  assert.equal((b[6] << 8) | b[7], 3000);
  assert.equal(b[12], 4);
  assert.equal(b[21], xor1to20(b));
});

test('stop and pause', () => {
  const s = buildCommand({ cmd: 'stop', kmh: 3 });
  assert.equal(s[12], 0);
  assert.equal(s[6], 0); assert.equal(s[7], 0);
  assert.equal(s[8], 1);
  const p = buildCommand({ cmd: 'pause', kmh: 3 });
  assert.equal(p[12], 2);
  assert.equal(p[6], 0); assert.equal(p[7], 0);
});

test('start/set clamp out-of-range speed', () => {
  const b = buildCommand({ cmd: 'set', kmh: 99 });
  assert.equal((b[6] << 8) | b[7], 6000);
});

test('unknown command throws', () => {
  assert.throws(() => buildCommand({ cmd: 'fly', kmh: 2 }));
});

test('wrap heartbeat', () => {
  assert.equal(toHex(wrap(HEARTBEAT, 7)), '4D 00 07 05 6A 05 FD F8 43');
  assert.equal(wrap(HEARTBEAT, 256)[2], 0);
});

function payload({ speed = 0, distM = 0, steps = 0, ms = 0, flags = 0 } = {}) {
  const p = new Uint8Array(40);
  p[0] = 0x6a; p[1] = 40;
  p[3] = speed >> 8; p[4] = speed & 0xff;
  new DataView(p.buffer).setUint32(7, distM);
  new DataView(p.buffer).setUint32(14, steps);
  new DataView(p.buffer).setUint32(20, ms);
  p[26] = flags;
  return p;
}

test('parseStatus short / garbage', () => {
  assert.equal(parseStatus(new Uint8Array(10)), null);
  assert.equal(parseStatus(new Uint8Array(0)), null);
});

test('parseStatus raw payload', () => {
  const s = parseStatus(payload({ speed: 3000, distM: 1250, steps: 812, ms: 65000, flags: 0x08 }));
  assert.deepEqual(s, { speed: 3, distanceKm: 1.25, steps: 812, durationS: 65, state: 'running' });
});

test('parseStatus states', () => {
  assert.equal(parseStatus(payload({ flags: 0x18 })).state, 'starting');
  assert.equal(parseStatus(payload({ flags: 0x10 })).state, 'paused');
  assert.equal(parseStatus(payload({ flags: 0x00 })).state, 'stopped');
});

test('parseStatus strips 4D prefix', () => {
  const p = payload({ speed: 3000, flags: 0x08 });
  const framed = new Uint8Array(p.length + 4);
  framed.set([0x4d, 0x00, 0x03, p.length]); framed.set(p, 4);
  const s = parseStatus(framed);
  assert.equal(s.speed, 3);
  assert.equal(s.state, 'running');
});

test('parseStatus drops implausible values', () => {
  const s = parseStatus(payload({ speed: 30000, distM: 2_000_000, steps: 20_000_000 }));
  assert.equal('speed' in s, false);
  assert.equal('distanceKm' in s, false);
  assert.equal('steps' in s, false);
});

test('parseStatus ignores long packets that are not status frames', () => {
  const p = payload({ speed: 3000, flags: 0x08 });
  p[0] = 0x00;
  assert.equal(parseStatus(p), null);
  p[0] = 0x68; // seen in azmke's sample frame
  assert.equal(parseStatus(p).speed, 3);
});

// Real frames from a DeerRun Q2 ("Mindtree-HID", fba0 variant), 2026-12-13.
const hex = (s) => Uint8Array.from(s.trim().split(/\s+/), (h) => parseInt(h, 16));
const Q2_RUNNING = hex('67 3C 00 03 E8 03 E8 00 00 00 02 00 00 00 00 00 00 00 00 00 00 00 1B 58 73 25 08 17 70 00 05 05 01 00 00 00 00 00 00 00 0A 02 03 00 00 00 00 05 00 00 00 00 00 00 00 00 00 00 4B 43');
const Q2_PAUSED = hex('67 3C 00 00 00 03 E8 00 00 00 02 00 00 00 00 00 00 00 00 00 00 00 1F 33 73 25 10 17 70 00 05 05 00 00 00 00 00 00 00 00 00 FF D6 00 00 00 00 05 00 00 00 00 00 00 00 00 00 00 F4 43');
const Q2_STARTING = hex('67 3C 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 73 25 18 17 70 00 05 05 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 05 00 00 00 00 00 00 00 00 00 00 10 43');

test('parseStatus reads real DeerRun Q2 frames', () => {
  assert.deepEqual(parseStatus(Q2_RUNNING), { speed: 1, distanceKm: 0.002, steps: 0, durationS: 7, state: 'running' });
  assert.equal(parseStatus(Q2_PAUSED).state, 'paused');
  assert.equal(parseStatus(Q2_PAUSED).speed, 0);
  assert.equal(parseStatus(Q2_PAUSED).durationS, 7);
  assert.equal(parseStatus(Q2_STARTING).state, 'starting');
});
