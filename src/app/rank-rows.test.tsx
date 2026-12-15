// @vitest-environment jsdom
// #274 (engine): the in-game ranks (#50 / #100 / #200) are the tiers above the % tiers. They share
// the tier table, the slice's tier chips, the chances and the damage checker with the % tiers.
import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import Providers from "./providers";
import { Distribution } from "./server-view";
import { damage, text } from "@/lib/i18n";
import { tierPlacement } from "@/lib/numbers";
import { chances, tierFor, tiersOf } from "@/lib/slice";
import type { Prediction, RankCell } from "@/lib/outbox";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const band = (level: number, lo: number, hi: number) => ({ level, lo, hi, method: "conformal_walk_forward" });
const RANKS: RankCell[] = [
  { rank: 200, value: 410, lo: 400, hi: 420, level: 0.9 },
  { rank: 50, value: 470, lo: 460, hi: 480, level: 0.9 },
  { rank: 100, value: 440, lo: 430, hi: 450, level: 0.8 },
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
const tableTiers = (el: HTMLElement) => [...el.querySelectorAll("tbody tr")].map((r) => r.querySelector("td")?.textContent);
const chips = (el: HTMLElement) => [...el.querySelectorAll(".MuiChip-label")].map((c) => c.textContent);

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
});

describe("the ranks as the top tiers", () => {
  const p = doc(RANKS);
  const tiers = tiersOf(p, p.cells!);

  it("puts the ranks above the % tiers, best first", () => {
    expect(tiers.map((x) => x.key)).toEqual(["r50", "r100", "r200", "p0.5", "p0.7", "p1", "p2", "p3", "p5", "p10"]);
  });

  it("gives a rank its own range and a % tier the 3% band scaled to it", () => {
    expect(tiers[0]).toMatchObject({ value: 470, lo: 460, hi: 480, level: 0.9 });
    expect(tiers[3]).toMatchObject({ value: 400, lo: 400 * 280 / 300, hi: 400 * 320 / 300, level: 0.9 });
  });

  it("shows them in one table and one row of slice chips", () => {
    const el = draw(p);
    expect(tableTiers(el)).toEqual(["#50", "#100", "#200", "0.5%", "0.7%", "1%", "2%", "3%", "5%", "10%"]);
    expect(chips(el)).toEqual(expect.arrayContaining(["#50", "#100", "#200", "0.5%", "3%"]));
    const row50 = [...el.querySelectorAll("tbody tr")][0].querySelectorAll("td");
    expect(row50[2].textContent).toBe(`${damage("en", 460)} – ${damage("en", 480)}`);
    expect([...el.querySelectorAll("tbody tr")][1].querySelectorAll("td")[2].textContent).toContain("(80%)");
  });

  it("leaves the page as before without rank cells", () => {
    const el = draw(doc());
    expect(tableTiers(el)).toEqual(["0.5%", "0.7%", "1%", "2%", "3%", "5%", "10%"]);
  });

  it("gives each tier its chance from its own spread, even at its forecast", () => {
    const odds = chances(tiers, 470);
    expect(odds.get("r50")).toBeCloseTo(0.5, 6);
    expect(odds.get("r100")).toBeGreaterThan(0.98);
    expect(tierFor(tiers, 470)).toBe("r50");
  });

  it("places a damage among the ranks and the % tiers alike", () => {
    expect(tierPlacement(tiers, 475)).toEqual({ kind: "above", tier: { rank: 50 } });
    expect(tierPlacement(tiers, 460)).toEqual({ kind: "rank", rank: 50 });        // nearer #50 (470) than #100 (440)
    expect(tierPlacement(tiers, 445)).toEqual({ kind: "rank", rank: 100 });
    expect(tierPlacement(tiers, 420)).toEqual({ kind: "rank", rank: 200 });       // #100 440 .. #200 410
    expect(text("en").calcRank(100)).toBe("About #100");
    // between #200 (410) and 0.5% (400): the % curve's top segment (0.5% 400, 0.7% 370) carried up
    const up = tierPlacement(tiers, 405);
    expect(up).toMatchObject({ kind: "at" });
    expect(up && "percentile" in up ? up.percentile : 0).toBeCloseTo(Math.exp(Math.log(0.5) + (Math.log(0.7) - Math.log(0.5)) / -30 * 5), 9);
    expect(up && "percentile" in up ? up.percentile : 1).toBeLessThan(0.5);
    expect(tierPlacement(tiers, 330)).toMatchObject({ kind: "at" });
    expect(tierPlacement(tiers, 100)).toEqual({ kind: "below", tier: { pct: 10 } });
    expect(text("en").sliceTitle({ rank: 50 })).toBe("Where the #50 line may end up");
  });
});
