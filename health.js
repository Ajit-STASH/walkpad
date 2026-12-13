// Hand a finished walk to an Apple Shortcut, which logs it to Apple Health on the phone.
// Nothing goes over the network: shortcuts:// opens the Shortcuts app on the same device.

export const SHORTCUT_NAME = 'Walkpad to Health';
const MIN_SECONDS = 60;

const pad2 = (n) => String(n).padStart(2, '0');

/** "YYYY-MM-DD HH:MM:SS" in local time: the form Shortcuts' date detection reads reliably. */
export function localStamp(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} `
    + `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

/** Only time and distance: steps and energy come from the wearer's ring or watch. */
export function walkPayload({ start, end, durationS, distanceKm }) {
  return {
    start: localStamp(start),
    end: localStamp(end),
    minutes: Math.round(((durationS ?? 0) / 60) * 10) / 10,
    km: Number.isFinite(distanceKm) ? Math.round(distanceKm * 1000) / 1000 : 0,
  };
}

export function shortcutUrl(walk, name = SHORTCUT_NAME) {
  // encodeURIComponent, not URLSearchParams: Shortcuts may not decode '+' as a space.
  const e = encodeURIComponent;
  return `shortcuts://run-shortcut?name=${e(name)}&input=text&text=${e(JSON.stringify(walkPayload(walk)))}`;
}

export function worthSaving(durationS) {
  return Number.isFinite(durationS) && durationS >= MIN_SECONDS;
}
