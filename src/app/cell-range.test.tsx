// @vitest-environment jsdom
// #152: a % tier further down the ranking (15/20/30%, bobmst/solo_raid_predict#304) is uncertain
// mostly through the curve's shape, so its cell carries its own range (contract 0.11.0). The table,
// the chances and the chart's shading use that range; a cell without level keeps the line's band.
import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import Providers from "./providers";
import { Distribution } from "./server-view";
import { damage, text } from "@/lib/i18n";
import { cellEdge, chances, ownRange, tiersOf } from "@/lib/slice";
import type { Cell, Prediction } from "@/lib/outbox";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const band = (level: number, lo: number, hi: number) => ({ level, lo, hi, method: "conformal_walk_forward" });
const TOP: Cell[] = [0.5, 0.7, 1, 2, 3, 5, 10].map((percentile, i) => ({ percentile, value: 400 - i * 30 }));
const TAIL: Cell[] = [
  { percentile: 15, value: 150, lo: 135, hi: 165, level: 0.9 },
  { percentile: 20, value: 100, lo: 85, hi: 115, level: 0.9 },
  { percentile: 30, value: 40, lo: 28, hi: 52, level: 0.8 },
];
const doc = (cells: Cell[]) => ({
  season: 45, server: "kr", prediction: 280, state: { known_days: 4, raid_day: 4 },
  band: band(0.9, 266, 294), bands: [band(0.5, 273, 287), band(0.9, 266, 294)],
  cells,
  residuals: [{ season: 44, error_pct: 2 }, { season: 43, error_pct: -3 }, { season: 42, error_pct: 1 }],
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
const rows = (el: HTMLElement) => [...el.querySelectorAll("tbody tr")].map((r) => [...r.querySelectorAll("td")].map((d) => d.textContent));

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
});

describe("a % tier with its own range", () => {
  const p = doc([...TOP, ...TAIL]);
  const tiers = tiersOf(p, p.cells!);

  it("reads the range only when the cell states a level", () => {
    expect(ownRange(TAIL[0])).toEqual({ level: 0.9, lo: 135, hi: 165 });
    expect(ownRange({ percentile: 10, value: 220, lo: 209, hi: 231 })).toBeNull();
  });

  it("gives the tier its own range and the others the 3% band scaled", () => {
    const t15 = tiers.find((x) => x.key === "p15")!;
    expect(t15).toMatchObject({ value: 150, lo: 135, hi: 165, level: 0.9 });
    const t10 = tiers.find((x) => x.key === "p10")!;
    expect(t10).toMatchObject({ value: 220, lo: 220 * 266 / 280, hi: 220 * 294 / 280, level: 0.9 });
  });

  it("shows the range, with its level when it differs from the widest band", () => {
    const el = draw(p);
    const r = rows(el);
    expect(r.map((x) => x[0])).toEqual(["0.5%", "0.7%", "1%", "2%", "3%", "5%", "10%", "15%", "20%", "30%"]);
    expect(r[7][2]).toBe(`${damage("en", 135)} – ${damage("en", 165)}`);
    expect(r[9][2]).toContain("(80%)");
    expect(r[7][1]).not.toContain("~");
  });

  it("takes the chance from the tier's own spread", () => {
    const odds = chances(tiers, 150);
    expect(odds.get("p15")).toBeCloseTo(0.5, 6);
    expect(odds.get("p20")).toBeGreaterThan(0.99);
  });

  it("shades the chart out to the cell's own edge at the widest band, nested bands in proportion", () => {
    const widest = { level: 0.9, lo: 266, hi: 294 };
    const narrow = { level: 0.5, lo: 273, hi: 287 };
    expect(cellEdge(p, TAIL[0], widest, "lo")).toBeCloseTo(135, 6);
    expect(cellEdge(p, TAIL[0], widest, "hi")).toBeCloseTo(165, 6);
    expect(cellEdge(p, TAIL[0], narrow, "hi")).toBeCloseTo(150 + 15 / 2, 6);
    expect(cellEdge(p, TOP[6], widest, "lo")).toBeCloseTo(220 * 266 / 280, 6);
  });

  it("leaves a document without levels as before", () => {
    const el = draw(doc(TOP));
    expect(rows(el).map((x) => x[0])).toEqual(["0.5%", "0.7%", "1%", "2%", "3%", "5%", "10%"]);
  });
});
