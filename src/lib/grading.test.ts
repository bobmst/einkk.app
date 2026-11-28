// What the track record shows (#129): the forecast of record before history.path_from_season,
// the last forecast before the close (and the raid's mean miss) from it on.
import { describe, expect, it } from "vitest";
import { pathFrom, shown, signedPct, wholePath } from "./grading";
import type { HistoryEntry } from "./outbox";

const band = { lo: 290, hi: 310, level: 0.85, method: "conformal_walk_forward" as const };
const record: HistoryEntry = { season: 43, server: "jp", forecast: 300, band, grading: { error_pct: -0.5, hit: true } };
const graded: HistoryEntry = {
  season: 44, server: "jp", forecast: 300, band, grading: { error_pct: 0.5, hit: true },
  path: { error_pct: 2.3, hit_share: 0.8, level: 0.86, revisions: 240,
    last: { issued_at: "2026-12-09T19:40:00Z", forecast: 303, band: { lo: 296, hi: 310, level: 0.85 },
      error_pct: 1.48, hit: true } },
};
const pending: HistoryEntry = { season: 44, server: "na", forecast: 310, band, grading: null, path: null };

describe("shown", () => {
  it("keeps the forecast of record before the measure changes", () => {
    expect(shown(record)).toEqual({ forecast: 300, band, error: -0.5, hit: true, average: null, graded: true,
      wholePath: false });
  });
  it("shows the last forecast and the raid's mean miss from it on, not the record", () => {
    expect(shown(graded)).toMatchObject({ forecast: 303, band: { lo: 296, hi: 310 }, error: 1.48, hit: true,
      average: 2.3, graded: true, wholePath: true });
  });
  it("is not graded while the path is null, even with the record graded", () => {
    expect(shown({ ...pending, grading: { error_pct: 1, hit: true } })).toMatchObject({ graded: false, wholePath: true,
      forecast: 310, error: null });
  });
});

describe("pathFrom", () => {
  it("takes the document's season, else the first entry graded on the path", () => {
    expect(pathFrom([record, graded], 44)).toBe(44);
    expect(pathFrom([record, pending, graded])).toBe(44);
    expect(pathFrom([record])).toBeUndefined();
    expect(wholePath(record)).toBe(false);
  });
});

it("signs a miss with two decimals", () => {
  expect([signedPct(1.5), signedPct(-0.25), signedPct(0)]).toEqual(["+1.50%", "-0.25%", "0.00%"]);
});
