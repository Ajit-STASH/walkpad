import { Pad, describeError } from './ble.js?v=0.1.2';
import { clampSpeed, MIN_KMH } from './protocol.js?v=0.1.2';

const $ = (id) => document.getElementById(id);
const VERSION = '0.1.2';
const STORE_KEY = 'walkpad.lastSpeed';
const LOG_MAX = 200;

const pad = new Pad();
const logLines = [];
let target = clampSpeed(Number(localStorage.getItem(STORE_KEY)) || 3);
let state = 'stopped';
let padReportsTime = false;
let padReportsDistance = false;
let localSeconds = 0;
let localKm = 0;
let lastSpeed = 0;
let lastTick = 0;
let clock = null;
let wantMoving = false; // what the user asked for; decides whether speed taps are sent
let walkEnded = true;   // next Start begins a fresh walk
let connecting = false;
let speedSyncPending = false; // the Q2 starts at 1.0 km/h whatever Start asks for; resend once running

const controls = [$('slower'), $('faster'), $('start'), $('pause'), $('stop'),
  ...document.querySelectorAll('.presets button')];

function log(line) {
  const t = new Date().toLocaleTimeString([], { hour12: false });
  logLines.push(`${t} ${line}`);
  if (logLines.length > LOG_MAX) logLines.shift();
  $('log').textContent = logLines.slice(-50).join('\n');
}

function setStatus(text, kind = '') {
  $('status').textContent = text;
  $('status').className = `status ${kind}`;
}

function fmtTime(s) {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

function renderTarget() {
  $('target').textContent = pad.connected ? `target ${target.toFixed(1)}` : '';
  document.querySelectorAll('.presets button').forEach((b) => {
    b.classList.toggle('active', Number(b.dataset.kmh) === target);
  });
}

function setConnectedUI(on) {
  controls.forEach((b) => { b.disabled = !on; });
  $('connect').textContent = on ? 'Disconnect' : 'Connect to walking pad';
  $('connect').classList.toggle('connected', on);
  $('variant').textContent = on ? pad.variant : '–';
  renderTarget();
}

function setTarget(kmh, sendNow = true) {
  target = clampSpeed(kmh);
  localStorage.setItem(STORE_KEY, String(target));
  renderTarget();
  if (sendNow && wantMoving) pad.send('set', target);
}

// Client-side fallback for time and distance when the pad does not report them.
function startClock() {
  stopClock();
  lastTick = performance.now();
  clock = setInterval(() => {
    const now = performance.now();
    const dt = (now - lastTick) / 1000;
    lastTick = now;
    if (state !== 'running') return;
    localSeconds += dt;
    localKm += (lastSpeed * dt) / 3600;
    if (!padReportsTime) $('time').textContent = fmtTime(Math.floor(localSeconds));
    if (!padReportsDistance) $('distance').textContent = localKm.toFixed(2);
  }, 1000);
}
function stopClock() { clearInterval(clock); clock = null; }

pad.addEventListener('log', (e) => log(e.detail));
pad.addEventListener('packet', (e) => log(`${e.detail.dir === 'in' ? '←' : '→'} ${e.detail.hex}`));

pad.addEventListener('status', (e) => {
  const s = e.detail;
  if (s.speed !== undefined) {
    lastSpeed = s.speed;
    $('speed').textContent = s.speed.toFixed(1);
  }
  if (s.durationS !== undefined && s.durationS > 0) {
    padReportsTime = true;
    $('time').textContent = fmtTime(s.durationS);
  }
  if (s.distanceKm !== undefined && s.distanceKm > 0) {
    padReportsDistance = true;
    $('distance').textContent = s.distanceKm.toFixed(2);
  }
  if (s.steps !== undefined && s.steps > 0) $('steps').textContent = String(s.steps);
  if (s.state === 'running' && speedSyncPending && wantMoving) {
    speedSyncPending = false;
    if (s.speed === undefined || Math.abs(s.speed - target) > 0.05) {
      log(`Pad running at ${s.speed ?? '?'} km/h; sending target ${target.toFixed(1)}`);
      pad.send('set', target);
    }
  }
  if (s.state && s.state !== state) {
    state = s.state;
    setStatus(`Connected · ${state}`, 'ok');
  }
});

pad.addEventListener('disconnected', (e) => {
  stopClock();
  wantMoving = false;
  walkEnded = true;
  state = 'stopped';
  setConnectedUI(false);
  setStatus(e.detail || 'Disconnected', 'bad');
  log(e.detail || 'Disconnected');
});

async function connect(acceptAll) {
  if (connecting) return;
  if (pad.connected) { await pad.disconnect(); return; }
  connecting = true;
  setStatus('Connecting…');
  try {
    await pad.connect(acceptAll);
    setConnectedUI(true);
    setStatus('Connected', 'ok');
    startClock();
  } catch (err) {
    const cancelled = err?.name === 'NotFoundError';
    setStatus(cancelled ? 'Not connected' : 'Could not connect', cancelled ? '' : 'bad');
    log(`Connect failed: ${describeError(err)}`);
  } finally {
    connecting = false;
  }
}

function resetWalk() {
  localSeconds = 0; localKm = 0;
  padReportsTime = false; padReportsDistance = false;
  $('time').textContent = '0:00';
  $('distance').textContent = '0.00';
  $('steps').textContent = '–';
}

$('connect').addEventListener('click', () => connect(false));
$('connect-all').addEventListener('click', () => connect(true));
$('slower').addEventListener('click', () => setTarget(target - 0.1));
$('faster').addEventListener('click', () => setTarget(target + 0.1));
document.querySelectorAll('.presets button').forEach((b) => {
  b.addEventListener('click', () => setTarget(Number(b.dataset.kmh)));
});
// Local state is optimistic; the pad's own status reports overwrite it when they arrive.
function setLocalState(s) {
  state = s;
  setStatus(`Connected · ${s}`, 'ok');
}
$('start').addEventListener('click', () => {
  if (walkEnded) resetWalk();
  walkEnded = false;
  wantMoving = true;
  speedSyncPending = true;
  pad.send('start', target || MIN_KMH);
  lastSpeed = target;
  setLocalState('running');
});
$('pause').addEventListener('click', () => { wantMoving = false; pad.send('pause'); setLocalState('paused'); });
$('stop').addEventListener('click', () => {
  wantMoving = false;
  walkEnded = true;
  pad.send('stop');
  setLocalState('stopped');
});
// Leaving the page: try to stop the belt (best effort; the pad's own timeout is the backstop).
window.addEventListener('pagehide', () => pad.stopNow());
$('copy').addEventListener('click', async () => {
  const text = [`walkpad: ${VERSION}`, `variant: ${pad.variant ?? '-'}`, `ua: ${navigator.userAgent}`, ...logLines].join('\n');
  try {
    await navigator.clipboard.writeText(text);
    $('copy').textContent = 'Copied';
  } catch {
    $('copy').textContent = 'Copy failed: select the log by hand';
  }
  setTimeout(() => { $('copy').textContent = 'Copy log'; }, 2000);
});

if (!navigator.bluetooth) {
  $('unsupported').hidden = false;
  $('connect').disabled = true;
  $('connect-all').disabled = true;
}
$('speed').textContent = '0.0';
$('version').textContent = VERSION;
renderTarget();
