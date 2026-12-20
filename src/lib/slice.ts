// Where a tier's final line may land: a smooth curve over the possible final
// values, and the chance a given score clears it. Built from the forecast's own
// walk-forward misses (prediction.residuals), each taken both ways round: with
// 6-15 seasons their signs are mostly noise, and a walk-forward over S12-S41
// scored the signed curve worse on every route (bobmst/einkk.app#50). The range
// the slice marks is not read off this curve: it is the engine's band, the same
// one the tier table shows (#92), so the page never shows two ranges for one line.
import type { TierId } from "./i18n";
import type { Cell, Prediction } from "./outbox";

export type Band = { level: number; lo: number; hi: number };

/** The prediction's bands, narrowest first; a pre-0.2 document has just the one. */
export function bandsOf(p: Prediction): Band[] {
  if (p.bands?.length) return p.bands;
  return [{ level: p.band.level ?? 0.9, lo: p.band.lo, hi: p.band.hi }];
}

/** A tier's range: the widest band scaled to the tier's forecast damage, as the tier table shows it. */
export function tierRange(p: Prediction, value: number): Band {
  const band = bandsOf(p).at(-1)!;
  return { level: band.level, lo: (value * band.lo) / p.prediction, hi: (value * band.hi) / p.prediction };
}

/** A % cell's own range (contract 0.11.0: lo, hi and level), or null when it carries the line's band. */
export function ownRange(c: Cell): Band | null {
  return c.level !== undefined && c.lo !== undefined && c.hi !== undefined ? { level: c.level, lo: c.lo, hi: c.hi } : null;
}

/**
 * A cell's edge at one of the line's bands, as the chart shades it: the band scaled to the cell,
 * and for a cell with its own range, its distance from the value stretched so the widest band
 * reaches the cell's own edge (the nested bands keep their proportions).
 */
export function cellEdge(p: Prediction, c: Cell, b: Band, side: "lo" | "hi"): number {
  const scaled = (c.value * b[side]) / p.prediction;
  const own = ownRange(c);
  if (!own) return scaled;
  const widest = bandsOf(p).at(-1)!;
  const lineGap = Math.abs(widest[side] / p.prediction - 1);
  const ownGap = Math.abs(own[side] / c.value - 1);
  if (lineGap <= 0) return own[side];
  return c.value * (1 + (b[side] / p.prediction - 1) * (ownGap / lineGap));
}

const SQRT2 = Math.SQRT2;

/** final / forecast ratios the misses imply, each miss both ways round:
 *  error_pct is (forecast − final) / final, so a miss m gives 1 / (1 ± m). */
export function ratios(p: Prediction): number[] {
  const misses = (p.residuals ?? []).map((r) => Math.abs(r.error_pct) / 100).filter((m) => m < 1);
  if (misses.length >= 3) return misses.flatMap((m) => [1 / (1 + m), 1 / (1 - m)]);
  // an older document without residuals: a normal shape matching its band
  const band = p.bands?.length ? p.bands[p.bands.length - 1] : { ...p.band, level: p.band.level ?? 0.9 };
  return bandRatios(p.prediction, band.lo, band.hi, band.level ?? 0.9);
}

/** final / forecast ratios for a line known only by its band: a normal shape matching it. */
export function bandRatios(value: number, lo: number, hi: number, level: number): number[] {
  const sd = (hi - lo) / 2 / value / normalQuantile(0.5 + level / 2);
  return [-1.5, -1, -0.5, 0, 0.5, 1, 1.5].flatMap((z) => [1 + z * sd, 1 - z * sd]);
}

/**
 * Every tier the page shows, best first: the in-game ranks (#50, #100, #200; contract 0.10.0),
 * the finer tiers above the top % tier, then the % tiers.
 * A % tier carries the 3% line's band scaled to it and the line's misses (ratios); a rank, and a
 * % tier whose cell has its own range (contract 0.11.0), carries that range and a shape matching it.
 */
export interface Tier {
  key: string;
  id: TierId;
  value: number;
  lo: number;
  hi: number;
  level: number;
  xs: number[];
  extrapolated?: boolean;
}

export const tierKey = (id: TierId) => ("pct" in id ? `p${id.pct}` : `r${id.rank}`);
/** A tier's short label: "0.5%", or "#50" for an in-game rank. */
export const tierLabel = (id: TierId) => ("pct" in id ? `${id.pct}%` : `#${id.rank}`);

export function tiersOf(p: Prediction, cells: Cell[]): Tier[] {
  const xs = ratios(p);
  const pcts: Tier[] = [...cells].sort((a, b) => a.percentile - b.percentile).map((c) => {
    const own = ownRange(c);               // a tier with its own range (contract 0.11.0) is shaped like a rank
    return {
      key: tierKey({ pct: c.percentile }), id: { pct: c.percentile }, value: c.value,
      ...(own ?? tierRange(p, c.value)), xs: own ? bandRatios(c.value, own.lo, own.hi, own.level) : xs,
      ...(c.extrapolated ? { extrapolated: true } : {}),
    };
  });
  const level = bandsOf(p).at(-1)!.level;
  const ranks: Tier[] = [...(p.rank_cells ?? [])].sort((a, b) => a.rank - b.rank).map((r) => {
    const own = r.lo !== undefined && r.hi !== undefined && r.level !== undefined
      ? { lo: r.lo, hi: r.hi, level: r.level } : { lo: r.value, hi: r.value, level };
    return { key: tierKey({ rank: r.rank }), id: { rank: r.rank }, value: r.value, ...own,
             xs: bandRatios(r.value, own.lo, own.hi, own.level) };
  });
  return [...ranks, ...pcts];
}

/** Silverman's rule, floored so a handful of near-equal misses still gives a curve. */
function silverman(xs: number[]): number {
  const n = xs.length;
  const mean = xs.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(n - 1, 1));
  return Math.max(1.06 * sd * n ** -0.2, 0.004);
}

function kde(xs: number[], h: number, x: number): number {
  return xs.reduce((s, xi) => s + Math.exp(-0.5 * ((x - xi) / h) ** 2), 0) / (xs.length * h * Math.sqrt(2 * Math.PI));
}

function peaks(xs: number[], h: number): number {
  const from = Math.min(...xs) - 3 * h;
  const to = Math.max(...xs) + 3 * h;
  let count = 0;
  let prev = kde(xs, h, from);
  let rising = true;
  for (let i = 1; i <= 200; i++) {
    const y = kde(xs, h, from + ((to - from) * i) / 200);
    if (rising && y < prev - 1e-12) count += 1;
    rising = y > prev + 1e-12 ? true : y < prev - 1e-12 ? false : rising;
    prev = y;
  }
  return count;
}

/** Silverman's bandwidth, widened to the smallest that gives one peak: a few
 *  scattered misses would otherwise draw humps the data can't support. */
export function bandwidth(xs: number[]): number {
  let h = silverman(xs);
  for (let i = 0; i < 80 && peaks(xs, h) > 1; i++) h *= 1.05;
  return h;
}

/** The curve at `points` ratios (normal kernel, unit area). */
export function density(xs: number[], points: number[]): number[] {
  const h = bandwidth(xs);
  return points.map((x) => kde(xs, h, x));
}

function cdfAt(xs: number[], h: number, ratio: number): number {
  return xs.reduce((s, xi) => s + 0.5 * (1 + erf((ratio - xi) / (h * SQRT2))), 0) / xs.length;
}

/** Chance the final line ends at or below `ratio` x forecast. */
export function cdf(xs: number[], ratio: number): number {
  return cdfAt(xs, bandwidth(xs), ratio);
}

/** Chance `score` makes each tier (its line ends at or below the score), by tier key. Each
 *  tier's line follows its own misses' shape (the % tiers share the 3% line's), scaled to it. */
export function chances(tiers: Tier[], score: number): Map<string, number> {
  const h = new Map<number[], number>();
  return new Map(tiers.map((t) => {
    if (!h.has(t.xs)) h.set(t.xs, bandwidth(t.xs));
    return [t.key, cdfAt(t.xs, h.get(t.xs)!, score / t.value)];
  }));
}

/** The ratio below which the final line ends with chance `q`. */
export function quantile(xs: number[], q: number): number {
  const h = bandwidth(xs);
  let lo = Math.min(...xs) - 8 * h;
  let hi = Math.max(...xs) + 8 * h;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (cdfAt(xs, h, mid) < q) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

function erf(x: number): number {                           // Abramowitz-Stegun 7.1.26
  const s = Math.sign(x);
  const a = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * a);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592)
    * t * Math.exp(-a * a);
  return s * y;
}

function normalQuantile(q: number): number {               // bisection on the cdf, good enough here
  let lo = -8, hi = 8;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (0.5 * (1 + erf(mid / SQRT2)) < q) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

/** "about 70%" style: a whole percent, held within 1-99 so it never claims certainty. */
export function chanceText(c: number): string {
  return `${Math.min(99, Math.max(1, Math.round(c * 100)))}%`;
}

/** A table cell's chance: a whole percent, blank under 1% and ">99%" at the top,
 *  so a sure tier and a hopeless one don't read as 99% and 1% odds. */
export function chanceCell(c: number): string {
  if (c < 0.005) return "";
  if (c > 0.995) return ">99%";
  return chanceText(c);
}

/** The tier the slice opens on: the one whose chance is nearest even, where the
 *  final line's spread decides it (a score between two tiers' ranges is nearly
 *  sure of one and nearly out of the other); 3% (or the first tier) with no score.
 *  Where chances have run out to 0 or 1 alike, the tier whose line is nearest the
 *  score in log terms; the higher tier on a full tie. */
export function tierFor(tiers: Tier[], score: number | null): string {
  const three = tierKey({ pct: 3 });
  if (!score) return tiers.some((t) => t.key === three) ? three : tiers[0].key;
  const odds = chances(tiers, score);
  const key = (t: Tier) => [Math.abs((odds.get(t.key) ?? 0) - 0.5), Math.abs(Math.log(score / t.value))];
  return tiers.reduce((best, t) => {
    const [a, b] = [key(t), key(best)];
    return a[0] < b[0] - 1e-9 || (Math.abs(a[0] - b[0]) <= 1e-9 && a[1] < b[1] - 1e-12) ? t : best;
  }).key;
}
