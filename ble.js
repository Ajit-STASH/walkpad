// Web Bluetooth connection to a PitPat-family pad. Emits: status, packet, disconnected, log.
import {
  VARIANTS, HEARTBEAT, PITPAT_UNLOCK, PITPAT_INIT2, buildCommand, wrap, parseStatus, toHex,
} from './protocol.js';

const TICK_MS = 300;
const STOP_RETRIES = 15; // ~4.5 s of repeated Stop until the pad reports stopped
const NAME_PREFIXES = ['PITPAT', 'PitPat', 'Pitpat', 'DeerRun', 'DEERRUN', 'Deerrun', 'Superun', 'SUPERUN'];
const SERVICES = Object.values(VARIANTS).map((v) => v.service);
// iOS hides 0x1801, so on iPhone only the 0x1910 path can work. Best effort either way.
const UNLOCK_PATHS = [[0x1801, 0x2b2a], [0x1910, 0x2b11]];
// Higher wins when two commands are queued between ticks.
const PRIORITY = { set: 1, start: 2, pause: 3, stop: 4 };

const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });

export class Pad extends EventTarget {
  constructor() {
    super();
    this.device = null;
    this.variant = null;
    this.connected = false;
    this._write = null;
    this._notify = null;
    this._counter = 0;
    this._queued = null; // { cmd, kmh }
    this._stopRetries = 0;
    this._busy = false;
    this._timer = null;
    this._onDisconnect = () => this._teardown('Pad disconnected');
    this._onNotify = (e) => {
      const bytes = new Uint8Array(e.target.value.buffer.slice(0));
      this._emit('packet', { dir: 'in', hex: toHex(bytes) });
      const status = parseStatus(bytes);
      if (!status) return;
      if (status.state === 'stopped') this._stopRetries = 0;
      this._emit('status', status);
    };
  }

  _emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
  _log(msg) { this._emit('log', msg); }

  async connect(acceptAll = false) {
    const optionalServices = [...SERVICES, 0x1801, 0x1910];
    const opts = acceptAll
      ? { acceptAllDevices: true, optionalServices }
      : {
        filters: [
          ...NAME_PREFIXES.map((namePrefix) => ({ namePrefix })),
          ...SERVICES.map((s) => ({ services: [s] })),
        ],
        optionalServices,
      };
    this.device = await navigator.bluetooth.requestDevice(opts);
    this._log(`Selected "${this.device.name ?? 'unnamed'}"`);
    try {
      const server = await this.device.gatt.connect();
      let service = null;
      for (const [key, v] of Object.entries(VARIANTS)) {
        try {
          service = await server.getPrimaryService(v.service);
          this.variant = key;
          break;
        } catch { /* try next */ }
      }
      if (!service) throw new Error('This device does not look like a PitPat-family walking pad.');
      const v = VARIANTS[this.variant];
      this._log(`Protocol variant: ${this.variant}`);

      this._write = await service.getCharacteristic(v.write);
      this._notify = await service.getCharacteristic(v.notify);
      this._notify.addEventListener('characteristicvaluechanged', this._onNotify);
      await this._notify.startNotifications();

      if (this.variant === 'fba0') await this._pitpatInit(server);

      this.device.addEventListener('gattserverdisconnected', this._onDisconnect);
      this.connected = true;
      this._timer = setInterval(() => this._tick(), TICK_MS);
    } catch (err) {
      // Never leave a half-open link: the pad accepts one connection and would be blocked.
      this._log(`Setup failed: ${err.message}`);
      this._detachListeners();
      if (this.device.gatt.connected) this.device.gatt.disconnect();
      this.variant = null;
      throw err;
    }
  }

  async _pitpatInit(server) {
    await this._raw(HEARTBEAT);
    for (const [s, c] of UNLOCK_PATHS) {
      try {
        const ch = await (await server.getPrimaryService(s)).getCharacteristic(c);
        await this._writeTo(ch, PITPAT_UNLOCK);
        this._log('Unlock sent');
        break;
      } catch { /* best effort */ }
    }
    await this._raw(PITPAT_INIT2);
  }

  async _writeTo(ch, bytes) {
    this._emit('packet', { dir: 'out', hex: toHex(bytes) });
    if (ch.writeValueWithoutResponse && ch.properties?.writeWithoutResponse && !ch.properties?.write) {
      await ch.writeValueWithoutResponse(bytes);
    } else {
      await ch.writeValue(bytes);
    }
  }

  async _raw(payload) {
    const v = VARIANTS[this.variant];
    const bytes = v.wrapped ? wrap(payload, this._counter) : payload;
    this._counter = (this._counter + 1) & 0xff;
    await this._writeTo(this._write, bytes);
  }

  _enqueue(cmd, kmh) {
    const q = this._queued;
    if (q && PRIORITY[q.cmd] > PRIORITY[cmd]) {
      // A pending Start absorbs a later speed change; a pending Stop/Pause ignores it.
      if (q.cmd === 'start' && cmd === 'set') q.kmh = kmh;
      return;
    }
    this._queued = { cmd, kmh };
  }

  async _tick() {
    if (this._busy || !this.connected) return;
    let job = this._queued;
    this._queued = null;
    if (!job && this._stopRetries > 0) {
      this._stopRetries -= 1;
      job = { cmd: 'stop' };
    }
    this._busy = true;
    try {
      await this._raw(job ? buildCommand(job) : HEARTBEAT);
    } catch (err) {
      this._log(`Write failed: ${err.message}`);
      if (job) this._enqueue(job.cmd, job.kmh); // retry next tick
    } finally {
      this._busy = false;
    }
  }

  /** Queue a command for the next tick. Stop beats everything and repeats until the pad reports stopped. */
  send(cmd, kmh) {
    if (!this.connected) return;
    if (cmd === 'stop') this._stopRetries = STOP_RETRIES;
    else if (cmd === 'start' || cmd === 'pause') this._stopRetries = 0;
    this._enqueue(cmd, kmh);
  }

  /** Send Stop straight away (waiting out any write in flight), then drop the link. */
  async disconnect() {
    if (this.connected && this._write) {
      clearInterval(this._timer);
      for (let i = 0; this._busy && i < 20; i++) await sleep(50);
      try { await this._raw(buildCommand({ cmd: 'stop' })); } catch (err) { this._log(`Stop on disconnect failed: ${err.message}`); }
    }
    if (this.device?.gatt?.connected) this.device.gatt.disconnect();
    this._teardown('Disconnected');
  }

  /** Best effort when the page is going away; cannot be awaited by the browser. */
  stopNow() {
    if (!this.connected || !this._write) return;
    this._raw(buildCommand({ cmd: 'stop' })).catch(() => {});
  }

  _detachListeners() {
    this._notify?.removeEventListener('characteristicvaluechanged', this._onNotify);
    this.device?.removeEventListener('gattserverdisconnected', this._onDisconnect);
  }

  _teardown(msg) {
    clearInterval(this._timer);
    this._timer = null;
    this._detachListeners();
    const was = this.connected;
    this.connected = false;
    this._queued = null;
    this._stopRetries = 0;
    this._busy = false;
    if (was) this._emit('disconnected', msg);
  }
}
