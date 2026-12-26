/**
 * Large numbers. Far in the game tokens and walls no longer fit in a normal number, so they are counted in a
 * unit: 10 to the power `unit`. It is 0 for the first few thousand rooms, where a token is just a token.
 * Only numbers with the same unit can be added or compared.
 */

/** Every quantity is kept at or below this, so nothing ever becomes Infinity. */
export const MAX = 1e300;

/** Force a computed value into 0..MAX. NaN becomes 0. */
export function clamp(x: number): number {
  if (Number.isNaN(x) || x < 0) return 0;
  return Math.min(x, MAX);
}

const UNITS = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No', 'Dc'];

/** This many times ten: the natural logarithm of an amount, turned into an amount in a unit. */
export const inUnit = (ln: number, unit: number): number => clamp(Math.exp(Math.min(ln - unit * Math.LN10, 700)));

/**
 * An amount in a unit. `plain` works it out directly, and is used as long as that fits; `ln` gives its
 * natural logarithm, which always fits.
 */
export function amount(plain: () => number, ln: () => number, unit: number): number {
  const x = unit === 0 ? plain() : MAX;
  return x < MAX ? x : inUnit(ln(), unit);
}

/** Large enough to change to a larger unit, in powers of ten, and where the numbers are after that. */
const TOO_LARGE = 250;
const STEP = 100;
/** The unit for amounts around 10 to the power `log10`: at least the one they have now. */
export const unitFor = (log10: number, now = 0): number => (log10 - now > TOO_LARGE ? STEP * Math.floor(log10 / STEP - 1) : now);

/** The same as format(), for a number of which only the natural logarithm is known. */
export const formatLn = (ln: number): string => {
  const unit = unitFor(ln / Math.LN10);
  return format(inUnit(ln, unit), unit);
};

/** Short text for a number: 950, 1.25K, 48.1M, 3.40e45, 3.4e120, and only the number of digits for the largest: e1205, e41393. */
export function format(value: number, unit = 0): string {
  if (unit > 0 && value > 0) {
    const log10 = Math.log10(value) + unit;
    if (log10 < 299) return format(10 ** log10 * (1 + 1e-9));
    const exp = Math.floor(log10 + 1e-9);
    const digits = 10 ** (log10 - exp);
    if (exp < 1000) return digits < 9.95 ? `${digits.toFixed(1)}e${exp}` : `1.0e${exp + 1}`;
    return `e${formatCount(exp)}`;
  }
  const x = clamp(value);
  if (x < 1000) return String(Math.floor(x));
  let exp = Math.floor(Math.log10(x) / 3);
  let scaled = x / 10 ** (exp * 3);
  // Guard against rounding up to "1000K".
  if (scaled >= 999.5) {
    exp += 1;
    scaled = 1;
  }
  const name = UNITS[exp];
  if (name === undefined) return x.toExponential(x < 1e100 ? 2 : 1).replace('e+', 'e');
  return scaled.toFixed(scaled < 9.995 ? 2 : scaled < 99.95 ? 1 : 0) + name;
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
