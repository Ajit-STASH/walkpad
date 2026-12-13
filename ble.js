// Web Bluetooth connection to a PitPat-family pad. Emits: status, packet, disconnected, log.
import {
  VARIANTS, HEARTBEAT, PITPAT_UNLOCK, PITPAT_INIT2, buildCommand, wrap, parseStatus, toHex,
} from './protocol.js';

const TICK_MS = 300;
const NAME_PREFIXES = ['PITPAT', 'PitPat', 'Pitpat', 'DeerRun', 'DEERRUN', 'Deerrun', 'Superun', 'SUPERUN'];
const SERVICES = Object.values(VARIANTS).map((v) => v.service);
const UNLOCK_PATHS = [[0x1801, 0x2b2a], [0x1910, 0x2b11]];

export class Pad extends EventTarget {
  constructor() {
    super();
    this.device = null;
    this.variant = null;
    this.connected = false;
    this._write = null;
    this._counter = 0;
    this._queued = null;
    this._queuedCmd = null;
    this._busy = false;
    this._timer = null;
    this._onDisconnect = () => this._teardown('Pad disconnected');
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
    this.device.addEventListener('gattserverdisconnected', this._onDisconnect);
    const server = await this.device.gatt.connect();

    let service = null;
    for (const [key, v] of Object.entries(VARIANTS)) {
      try {
        service = await server.getPrimaryService(v.service);
        this.variant = key;
        break;
      } catch { /* try next */ }
    }
    if (!service) {
      this._log('No known walking-pad service found on this device');
      this.device.gatt.disconnect();
      throw new Error('This device does not look like a PitPat-family walking pad.');
    }
    const v = VARIANTS[this.variant];
    this._log(`Protocol variant: ${this.variant}`);

    this._write = await service.getCharacteristic(v.write);
    const notify = await service.getCharacteristic(v.notify);
    notify.addEventListener('characteristicvaluechanged', (e) => {
      const bytes = new Uint8Array(e.target.value.buffer.slice(0));
      this._emit('packet', { dir: 'in', hex: toHex(bytes) });
      const status = parseStatus(bytes);
      if (status) this._emit('status', status);
    });
    await notify.startNotifications();

    if (this.variant === 'fba0') await this._pitpatInit(server);

    this.connected = true;
    this._timer = setInterval(() => this._tick(), TICK_MS);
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
    const bytes = v.wrapped ? wrap(payload, this._counter++) : payload;
    this._counter &= 0xff;
    await this._writeTo(this._write, bytes);
  }

  async _tick() {
    if (this._busy || !this.connected) return;
    this._busy = true;
    const payload = this._queued ?? HEARTBEAT;
    this._queued = null;
    this._queuedCmd = null;
    try {
      await this._raw(payload);
    } catch (err) {
      this._log(`Write failed: ${err.message}`);
    } finally {
      this._busy = false;
    }
  }

  /** Queue a command; the latest one wins and goes out on the next tick. */
  send(cmd, kmh) {
    if (!this.connected) return;
    // A speed change must not swallow a Start that has not gone out yet: fold it into the Start.
    if (cmd === 'set' && this._queuedCmd === 'start') cmd = 'start';
    this._queuedCmd = cmd;
    this._queued = buildCommand({ cmd, kmh });
  }

  disconnect() {
    if (this.device?.gatt?.connected) this.device.gatt.disconnect();
    else this._teardown('Disconnected');
  }

  _teardown(msg) {
    clearInterval(this._timer);
    this._timer = null;
    const was = this.connected;
    this.connected = false;
    this._queued = null;
    this._queuedCmd = null;
    this._busy = false;
    if (was || msg) this._emit('disconnected', msg);
  }
}
