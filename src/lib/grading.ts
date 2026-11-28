// What the track record shows for one season and server (contracts/history.schema.json).
// Up to History.path_from_season: the forecast of record, the first one once day 4's line
// was in, and its miss. From it on: the last forecast before the close and its miss, with
// the mean miss over the whole raid next to it. The engine computes both numbers; nothing
// here weighs or fits anything.
import type { HistoryEntry } from "./outbox";

export interface Shown {
  forecast?: number;
  band?: { lo: number; hi: number };
  error: number | null;           // signed %, of the forecast shown
  hit: boolean | null;            // its range held the final line; null without a range
  average: number | null;         // whole path only: the mean miss over the raid
  graded: boolean;
  wholePath: boolean;
}

/** True for a season graded on its whole published path (the entry carries `path`, even null). */
export const wholePath = (e: HistoryEntry): boolean => e.path !== undefined;

export function shown(e: HistoryEntry): Shown {
  if (wholePath(e)) {
    const p = e.path;
    if (!p) return { forecast: e.forecast, band: e.band, error: null, hit: null, average: null, graded: false, wholePath: true };
    return { forecast: p.last.forecast, band: p.last.band, error: p.last.error_pct, hit: p.last.hit,
      average: p.error_pct, graded: true, wholePath: true };
  }
  const g = e.grading;
  return { forecast: e.forecast, band: e.band, error: g ? g.error_pct : null, hit: g ? g.hit : null,
    average: null, graded: !!g, wholePath: false };
}

/** The first season the page grades on the whole path: the document's, else the first entry with `path`. */
export function pathFrom(entries: HistoryEntry[], stated?: number): number | undefined {
  if (stated !== undefined) return stated;
  const seasons = entries.filter(wholePath).map((e) => e.season);
  return seasons.length ? Math.min(...seasons) : undefined;
}

export const signedPct = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(2)}%`;
