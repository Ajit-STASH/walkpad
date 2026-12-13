# Walkpad — a private web remote for a PitPat-family walking pad

Approved by Ajit, 2026-12-13.

## Intent

Ajit lost the remote for his DeerRun Q2 walking pad. The maker's app (PitPat) wants an account and personal
data. He wants a remote he controls from his iPhone with no sign-in, no account and nothing leaving the phone,
that he can share with others by sending a link.

## Goals

- Start, pause, stop, speed up/down (0.1 km/h), speed presets (2, 3, 4, 5 km/h).
- Live read-out: speed, elapsed time, distance, steps (when the pad reports them).
- Works in Bluefy on iPhone; also Chrome on Mac/Android.
- Shareable: one HTTPS link.

## Non-goals

- Workout history, accounts, sync, cloud, analytics.
- Incline control unless a real test shows the pad responds to it.

## Anti-goals

- Anything that sends data anywhere except the pad.
- Third-party scripts, fonts or CDNs (supply-chain risk on a page that drives a motor).

## Constraints

- Safari/Chrome on iOS have no Web Bluetooth: Bluefy is the iPhone browser.
- Web Bluetooth needs HTTPS (or localhost).
- The exact protocol variant of the Q2 is unknown. Three are known in open source (see Approaches).
- The pad stops when it stops hearing heartbeats, so a lost connection is safe.

## Approaches

1. **Web page in Bluefy (chosen).** No install beyond a free browser, no 7-day re-signing, share by link.
2. Native iOS app — rejected: free signing expires every 7 days; sharing needs a paid account and TestFlight.
3. Safari web page — impossible: no Web Bluetooth on iOS.

## Protocol (builder's synthesis, Claude's call)

Sources: qdomyos-zwift `deerruntreadmill.cpp`, KeiranY/PitPat-WebBT (Unlicense), azmke/pitpat-treadmill-control (MIT).

- Variants by GATT service: `fba0` (write `fba1`, notify `fba2`, "pitpat"), `ffff` (`ff01`/`ff02`, "Superun BA04"),
  `fff0` (`fff1`/`fff2`).
- Command (23 bytes): `6A 17 00 00 00 00 SPD_H SPD_L RAMP INCL WEIGHT 00 CMD USER[8] XOR 43`.
  Speed = km/h × 1000, big-endian. CMD: 0 stop, 2 pause, 4 start/set (bit 3 clear = km/h). RAMP 1 for
  start/stop/pause, 5 for set-speed. XOR of bytes 1..20 inclusive.
- Heartbeat: `6A 05 FD F8 43`.
- `ffff`/`fff0` wrap every write as `4D 00 <counter> <len> <payload>`; `fba0` sends raw.
- `fba0` init (from QZ): heartbeat, optional unlock `6B 05 9D 98 43` on service 0x1801/0x1910 char 0x2b2a/0x2b11,
  `6A 05 D7 D2 43`. Unlock is best-effort (KeiranY works without it).
- Status: strip a 4-byte `4D 00 ..` prefix if present, then azmke layout: speed 3–4 /1000, distance 7–10 /1000 km,
  steps 14–17, duration 20–23 ms, flags 26 bits 3–4 = state. Any value failing a sanity check is not shown;
  time and distance fall back to client-side counting.
- Writes are serialised; a 300 ms tick sends the queued command or a heartbeat.

## Design

- Single static `index.html` + `protocol.js` (pure, unit-tested) + `app.js`. No dependencies, no build.
- Strict CSP: `default-src 'self'`; no network calls.
- Stores only last speed in `localStorage`.
- Diagnostics drawer: detected variant, raw hex of recent packets, "Copy log" — so a failed first test can be
  diagnosed from one paste.
- Hosted on GitHub Pages (publishing waits for Ajit's go-ahead).

## Left to the builder

Layout details, colours, exact sanity bounds, reconnect behaviour.
