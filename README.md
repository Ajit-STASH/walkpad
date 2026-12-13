# Walkpad

A private web remote for PitPat-family walking pads (DeerRun, Superun, PitPat). Start, pause, stop and set the
speed from your phone over Bluetooth, with no app account and no sign-in.

## Use it

**Link:** https://ajit-stash.github.io/walkpad/

- **iPhone:** install the free **Bluefy** browser from the App Store, open the Walkpad link in it, tap
  **Connect to walking pad**, and pick your pad. (Safari and Chrome on iPhone cannot use Bluetooth devices.)
- **Mac / Android:** open the link in Chrome.

Turn the pad on first, and close the PitPat app if it is open: a pad accepts only one connection at a time.

If the pad isn't listed, open **Diagnostics → Connect (show all devices)**. If it connects but doesn't respond,
tap **Copy log** in Diagnostics and send the text to whoever looks after this page.

## Apple Health

- **With an Apple Watch:** start *Indoor Walk* on the Watch. Turn off *Offer “Save to Apple Health”* in
  Settings & diagnostics on that phone so the walk isn't logged twice.
- **Without one:** build the one-time shortcut in the [set-up guide](https://ajit-stash.github.io/walkpad/health.html).
  After each walk of a minute or more, **Save to Apple Health** opens it with the walk's start, end, minutes and km,
  and it logs a Walking workout. Steps and energy are left to your ring or watch.

## Privacy

- One static page. No server, no account, no analytics, no cookies, no third-party scripts or fonts.
- A Content-Security-Policy blocks all network requests (`connect-src 'none'`).
- Stored in this browser only: your last speed (`walkpad.lastSpeed`) and whether to offer Save to Apple Health
  (`walkpad.healthPrompt`).
- Save to Apple Health opens the Shortcuts app on the same phone (`shortcuts://`); nothing goes over the network.

## Safety

- **Stop** has priority over everything and is re-sent until the pad reports it has stopped.
- **Disconnect** sends Stop first. Leaving the page tries to send Stop too.
- These pads are reported to stop by themselves when they stop hearing from the controller (phone locks, out of
  range). **That is not yet tested on the DeerRun Q2**, so keep the pad's own stop/safety key in reach.

## Develop

```bash
npm test                      # protocol unit tests (Node 22, no dependencies)
python3 -m http.server 8810   # Web Bluetooth works on localhost without HTTPS
```

Files: `protocol.js` (pure byte building/parsing), `health.js` (Shortcuts hand-off), `ble.js` (Web Bluetooth), `app.js` (UI),
`index.html`, `health.html` (set-up guide), `style.css`.

## Credits

Protocol worked out by others. Thank you to:

- [cagnulein/qdomyos-zwift](https://github.com/cagnulein/qdomyos-zwift): `deerruntreadmill.cpp`
- [KeiranY/PitPat-WebBT](https://github.com/KeiranY/PitPat-WebBT) (Unlicense)
- [azmke/pitpat-treadmill-control](https://github.com/azmke/pitpat-treadmill-control) (MIT)

Walkpad's code is written fresh, not copied. It is not affiliated with DeerRun or PitPat.

## Licence

MIT

**Releasing:** bump the `?v=` number in `index.html`, `health.html`, `app.js` and `ble.js` together (GitHub Pages lets browsers
cache files for 10 minutes; the version in the URL makes phones fetch the new code at once).
