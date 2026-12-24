/** Every quantity is kept at or below this, so nothing ever becomes Infinity. */
export const MAX = 1e300;

/** Force a computed value into 0..MAX. NaN becomes 0. */
export function clamp(x: number): number {
  if (Number.isNaN(x) || x < 0) return 0;
  return Math.min(x, MAX);
}

const UNITS = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No', 'Dc'];

/** Short text for a number: 950, 1.25K, 48.1M, 3.40e45, 3.4e120. */
export function format(value: number): string {
  const x = clamp(value);
  if (x < 1000) return String(Math.floor(x));
  let exp = Math.floor(Math.log10(x) / 3);
  let scaled = x / 10 ** (exp * 3);
  // Guard against rounding up to "1000K".
  if (scaled >= 999.5) {
    exp += 1;
    scaled = 1;
  }
  const unit = UNITS[exp];
  if (unit === undefined) return x.toExponential(x < 1e100 ? 2 : 1).replace('e+', 'e');
  return scaled.toFixed(scaled < 9.995 ? 2 : scaled < 99.95 ? 1 : 0) + unit;
}

/** Counts of rooms and walls: every digit, until that stops being readable. */
export function formatCount(value: number): string {
  return value < 1e6 ? String(Math.floor(value)) : format(value);
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return m > 0 ? `${h} h ${m} min` : `${h} h`;
  if (m > 0) return `${m} min`;
  return `${s} s`;
}
