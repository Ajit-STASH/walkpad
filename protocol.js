// Pure protocol helpers for PitPat-family walking pads (DeerRun, Superun, PitPat).
// Sources: qdomyos-zwift deerruntreadmill.cpp, KeiranY/PitPat-WebBT, azmke/pitpat-treadmill-control.

export const MIN_KMH = 1.0;
export const MAX_KMH = 6.0;

/** GATT layouts seen in the wild. `wrapped` variants prefix every write with 4D 00 <counter> <len>. */
export const VARIANTS = Object.freeze({
  fba0: Object.freeze({ service: 0xfba0, write: 0xfba1, notify: 0xfba2, wrapped: false }),
  ffff: Object.freeze({ service: 0xffff, write: 0xff01, notify: 0xff02, wrapped: true }),
  fff0: Object.freeze({ service: 0xfff0, write: 0xfff1, notify: 0xfff2, wrapped: true }),
});

export const HEARTBEAT = Uint8Array.of(0x6a, 0x05, 0xfd, 0xf8, 0x43);
export const PITPAT_UNLOCK = Uint8Array.of(0x6b, 0x05, 0x9d, 0x98, 0x43);
export const PITPAT_INIT2 = Uint8Array.of(0x6a, 0x05, 0xd7, 0xd2, 0x43);

export function clampSpeed(kmh) {
  if (!Number.isFinite(kmh)) return MIN_KMH;
  const tenths = Math.round(kmh * 10);
  return Math.min(MAX_KMH * 10, Math.max(MIN_KMH * 10, tenths)) / 10;
}

export function speedRaw(kmh) {
  return Math.round(kmh * 1000);
}

const CMD = { stop: 0, pause: 2, start: 4, set: 4 };

/** 23-byte command: 6A 17 00×4 SPD_H SPD_L RAMP INCL WEIGHT 00 CMD USER×8 XOR 43 */
export function buildCommand({ cmd, kmh = MIN_KMH }) {
  if (!(cmd in CMD)) throw new Error(`unknown command: ${cmd}`);
  const moving = cmd === 'start' || cmd === 'set';
  const raw = moving ? speedRaw(clampSpeed(kmh)) : 0;
  const b = new Uint8Array(23);
  b[0] = 0x6a;
  b[1] = 0x17;
  b[6] = (raw >> 8) & 0xff;
  b[7] = raw & 0xff;
  b[8] = cmd === 'set' ? 5 : 1; // ramp seconds
  b[9] = 0; // incline (untested, left at 0)
  b[10] = 0x50; // weight 80 kg
  b[12] = CMD[cmd] & 0xf7; // bit 3 clear = km/h
  let x = 0;
  for (let i = 1; i <= 20; i++) x ^= b[i];
  b[21] = x;
  b[22] = 0x43;
  return b;
}

export function wrap(payload, counter) {
  const out = new Uint8Array(payload.length + 4);
  out[0] = 0x4d;
  out[1] = 0x00;
  out[2] = counter & 0xff;
  out[3] = payload.length & 0xff;
  out.set(payload, 4);
  return out;
}

const STATES = { 24: 'starting', 8: 'running', 16: 'paused' };

/** Parse a status notification. Returns null when the packet is too short to be status. */
export function parseStatus(bytes) {
  if (!bytes || bytes.length === 0) return null;
  let p = bytes;
  if (p[0] === 0x4d && p.length > 4) p = p.subarray(4);
  if (p.length < 31) return null;
  // Status frames: 0x67 (DeerRun Q2, seen live), 0x68 (azmke sample), 0x6A (KeiranY/QZ). 0x6B is the speaker family.
  if (p[0] < 0x67 || p[0] > 0x6a) return null;
  const dv = new DataView(p.buffer, p.byteOffset, p.byteLength);
  const out = {};
  const speed = dv.getUint16(3) / 1000;
  if (speed <= 25) out.speed = speed;
  const distanceKm = dv.getUint32(7) / 1000;
  if (distanceKm <= 1000) out.distanceKm = distanceKm;
  const steps = dv.getUint32(14);
  if (steps <= 10_000_000) out.steps = steps;
  const durationS = Math.floor(dv.getUint32(20) / 1000);
  if (durationS <= 7 * 24 * 3600) out.durationS = durationS;
  out.state = STATES[p[26] & 24] ?? 'stopped';
  return out;
}

export function toHex(bytes) {
  return Array.from(bytes, (v) => v.toString(16).padStart(2, '0').toUpperCase()).join(' ');
}
