// @vitest-environment jsdom
// #274 (engine): the in-game rank forecasts sit in the tier table, by damage, each with its own range,
// and the checker says which of them a damage clears.
import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import Providers from "./providers";
import { Distribution } from "./server-view";
import { damage, text } from "@/lib/i18n";
import { rankPlacement } from "@/lib/numbers";
import { rankChance } from "@/lib/slice";
import type { Prediction, RankCell } from "@/lib/outbox";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const band = (level: number, lo: number, hi: number) => ({ level, lo, hi, method: "conformal_walk_forward" });
const RANKS: RankCell[] = [
  { rank: 200, value: 385, lo: 375, hi: 395, level: 0.9 },
  { rank: 50, value: 420, lo: 410, hi: 430, level: 0.9 },
  { rank: 100, value: 401, lo: 391, hi: 411, level: 0.8 },
];
const doc = (rank_cells?: RankCell[]) => ({
  season: 43, server: "kr", prediction: 300, state: { known_days: 4, raid_day: 4 },
  band: band(0.9, 280, 320), bands: [band(0.5, 290, 310), band(0.9, 280, 320)],
  cells: [0.5, 0.7, 1, 2, 3, 5, 10].map((percentile, i) => ({ percentile, value: 400 - i * 30 })),
  residuals: [{ season: 42, error_pct: 2 }, { season: 41, error_pct: -3 }, { season: 40, error_pct: 1 }],
  ...(rank_cells ? { rank_cells } : {}),
}) as unknown as Prediction;

let root: Root | null = null;
let host: HTMLElement | null = null;
function draw(p: Prediction) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(<Providers><Distribution p={p} lang="en" t={text("en")} /></Providers>));
  return host;
}
const firstColumn = (el: HTMLElement) => [...el.querySelectorAll("tbody tr")].map((r) => r.querySelector("td")?.textContent);

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
});

describe("rank rows in the tier table", () => {
  it("places each rank above the first tier it outscores, with its own range", () => {
    const el = draw(doc(RANKS));
    expect(firstColumn(el)).toEqual(["#50", "#100", "0.5%", "#200", "0.7%", "1%", "2%", "3%", "5%", "10%"]);
    const row50 = [...el.querySelectorAll("tbody tr")][0].querySelectorAll("td");
    expect(row50[2].textContent).toBe(`${damage("en", 410)} – ${damage("en", 430)}`);
    // a range at another level than the table's says its own level
    expect([...el.querySelectorAll("tbody tr")][1].querySelectorAll("td")[2].textContent).toContain("(80%)");
    expect(el.textContent).toContain(text("en").rankNote);
  });

  it("leaves the table as before without rank cells", () => {
    const el = draw(doc());
    expect(firstColumn(el)).toEqual(["0.5%", "0.7%", "1%", "2%", "3%", "5%", "10%"]);
    expect(el.textContent).not.toContain(text("en").rankNote);
  });
});

describe("rankPlacement", () => {
  it("says which rank forecasts a damage clears", () => {
    expect(rankPlacement(RANKS, 425)).toEqual({ kind: "above", rank: 50 });
    expect(rankPlacement(RANKS, 420)).toEqual({ kind: "above", rank: 50 });
    expect(rankPlacement(RANKS, 410)).toEqual({ kind: "between", above: 50, below: 100 });
    expect(rankPlacement(RANKS, 390)).toEqual({ kind: "between", above: 100, below: 200 });
    expect(rankPlacement(RANKS, 300)).toEqual({ kind: "below", rank: 200 });
    expect(rankPlacement([], 300)).toBeNull();
  });
});

describe("rankChance", () => {
  it("is even at the forecast, near certain past the range, and null without one", () => {
    expect(rankChance(RANKS[1], 420)).toBeCloseTo(0.5, 6);
    expect(rankChance(RANKS[1], 430)).toBeCloseTo(0.95, 2);       // the 90% range's top: 95% below it
    expect(rankChance(RANKS[1], 410)).toBeCloseTo(0.05, 2);
    expect(rankChance({ rank: 50, value: 420 }, 425)).toBeNull();
  });
});
