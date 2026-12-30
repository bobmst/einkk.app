// The collection planner's numbers against three independent references: SHIKI1255's own planner,
// scipy's linear programming (the "LP" values, 2026-12-30), and the averages players publish.
import { describe, expect, it } from "vitest";
import {
  DEFAULT_KITS, MARKS, MATERIALS, R_FIRST, markOf, percents, plan, record, table, topKits, work, type Request,
} from "./plan";
import LP from "./lp-scores.json";
import { ITEMS, MAX_LEVEL, RULES, TARGETS, type Item, type Target } from "./rules";

const kits = (R: number, SR: number, SSR: number) => ({ R, SR, SSR });
const ask = (item: Item, level: number, exp: number, target: Target, k: Request["kits"]): Request =>
  ({ item, start: { level, exp }, target, kits: k });
const total = (a: Request["kits"]) => a.R + a.SR + a.SSR;

/** level, EXP from, then R, SR, SSR; null for a kit the stock hasn't got. Written by lp_check.py --scores --json. */
const LP_TABLES = LP as { item: Item; target: Target; stock: string; cells: number[][] }[];

describe("rules", () => {
  it.each(ITEMS)("%s has a rate for every level, between 0 and 1", (item) => {
    for (const m of MATERIALS) {
      const { success_rates: rates, exp_per_action: exp } = RULES[item].materials[m];
      expect(rates).toHaveLength(MAX_LEVEL);
      expect(rates.every((p) => p > 0 && p <= 1)).toBe(true);
      expect(exp).toBeLessThanOrEqual(RULES[item].exp_per_level);
    }
  });
});

describe("average use, one kit only, 0 to 15", () => {
  // upgrades (10 kits each)
  it.each([
    ["SR", "R", 86.06], ["SR", "SR", 26.7], ["SR", "SSR", 11.72],
    ["R", "R", 17.01], ["R", "SR", 5.74], ["R", "SSR", 3],
  ] as const)("%s item with %s kits: %f", (item, kit, uses) => {
    const p = plan(ask(item, 0, 0, 15, { ...kits(0, 0, 0), [kit]: 5000 }));
    expect(p.kitsForThis[kit] / 10).toBeCloseTo(uses, 2);
    expect(p.kit).toBe(kit);
    expect(p.count).toBeCloseTo(500 / uses, 0);
  });

  it("the R-first hint's numbers", () => {
    const only = (item: Item, target: Target) => plan(ask(item, 0, 0, target, kits(9000, 0, 0))).kitsForThis.R;
    expect(Math.round(only("R", 15))).toBe(R_FIRST.traded);
    expect(Math.round(only("SR", 5))).toBe(R_FIRST.direct);
  });
});

describe("how many items a stock finishes", () => {
  it.each([
    ["SR", 0, 0, 15, [6000, 2000, 1000], 24.326047],     // SHIKI1255's planner: 24.33
    ["SR", 0, 0, 15, [3000, 1000, 500], 12.163024],
    ["SR", 0, 0, 15, [2000, 500, 100], 5.322698],        // 5.32
    ["SR", 0, 0, 15, [500, 500, 500], 7.001487],
    ["SR", 7, 1200, 15, [300, 70, 40], 1.428948],
    ["SR", 7, 1200, 15, [2000, 500, 100], 5.737677],
    ["SR", 7, 1200, 15, [0, 0, 200], 2.153649],
    ["SR", 7, 1200, 15, [100, 30, 10], 0.56832],         // short: this item only
    ["SR", 7, 1200, 10, [300, 70, 40], 2.401801],
    ["SR", 14, 0, 15, [300, 70, 40], 1.925955],
    ["SR", 14, 0, 15, [6000, 2000, 1000], 25.243299],
    ["SR", 14, 0, 15, [50, 10, 0], 1.010587],
    ["SR", 14, 0, 15, [40, 0, 0], 0.503709],
    ["SR", 3, 500, 5, [300, 0, 0], 2.072156],
    ["R", 0, 0, 15, [300, 70, 40], 4.429368],
    ["R", 7, 400, 15, [300, 70, 40], 4.837209],
    ["R", 7, 400, 15, [60, 0, 0], 0.596168],
    ["R", 10, 0, 15, [2000, 500, 100], 24.77199],
    ["R", 2, 300, 10, [100, 30, 10], 2.383136],
  ] as const)("%s item %i/%i to %i with %j: LP %f", (item, level, exp, target, [r, sr, ssr], lp) => {
    expect(plan(ask(item, level, exp, target, kits(r, sr, ssr))).count).toBeCloseTo(lp, 5);
  });

  it("has no jump where the stock covers exactly this item", () => {
    // only R kits from 14/0: this item takes 7.94 upgrades on average, so 7 is short and 8 is enough
    const at = (n: number) => plan(ask("SR", 14, 0, 15, kits(n * 10, 0, 0)));
    const one = at(5000).kitsForThis.R / 10;
    expect(at(7).count).toBeCloseTo(7 / one, 6);
    expect(at(8).count).toBeCloseTo(1 + (8 - one) / 86.06, 3);
    // a whole ladder of stocks: never down, and no step larger than one upgrade is worth
    for (const [level, item] of [[14, "SR"], [7, "SR"], [7, "R"]] as const) {
      let last = 0;
      for (let n = 1; n <= 60; n++) {
        const count = plan(ask(item, level, 0, 15, kits(n * 10, 20, 10))).count;
        expect(count).toBeGreaterThanOrEqual(last - 1e-9);
        if (n > 1) expect(count - last).toBeLessThan(0.15);
        last = count;
      }
    }
  });
});

describe("the edges", () => {
  it.each(ITEMS)("%s item: no kits, or fewer than 10 of each", (item) => {
    for (const k of [kits(0, 0, 0), kits(9, 9, 9)]) {
      const w = work(ask(item, 3, 0, 15, k));
      expect(w.plan).toMatchObject({ state: "no-kits", count: 0, chance: 0 });
      expect(w.table).toEqual(table(ask(item, 0, 0, 15, DEFAULT_KITS)));       // the default stock's
    }
  });

  it.each(TARGETS)("already at %i", (target) => {
    const p = plan(ask("SR", target, 0, target, kits(300, 70, 40)));
    expect(p).toMatchObject({ state: "done", chance: 1 });
    expect(total(p.kitsForThis)).toBe(0);
  });

  it("a kit below 10 is never advised", () => {
    const w = work(ask("SR", 11, 0, 15, kits(500, 9, 9)));
    expect(w.plan.kit).toBe("R");
    for (const x of [w.plan.now, ...w.table.map((c) => c.scores)]) {
      expect(percents(x)).toEqual({ R: 100, SR: null, SSR: null });
    }
  });

  it.each(ITEMS)("%s item: every start, target and kind of stock gives a plan that fits the stock", (item) => {
    const stocks = [kits(300, 70, 40), kits(999999, 999999, 999999), kits(999999, 10, 10), kits(10, 0, 999999),
      kits(0, 40, 0), kits(10, 10, 10)];
    for (const target of TARGETS) for (let level = 0; level < target; level++) for (const k of stocks) {
      for (const exp of [0, RULES[item].exp_per_level - 100]) {
        const w = work(ask(item, level, exp, target, k));
        expect(w.plan.state).toBe("ok");
        expect(w.plan.count).toBeGreaterThan(0);
        expect(topKits(w.plan.now)).toContain(w.plan.kit);
        expect(w.plan.chance).toBeGreaterThanOrEqual(0);
        expect(w.plan.chance).toBeLessThanOrEqual(1);
        for (const m of MATERIALS) {
          if (k[m] < 10) expect(w.plan.now[m]).toBeNull();
          else expect(w.plan.now[m]).toBeLessThanOrEqual(1 + 1e-6);
          if (w.plan.count >= 1) expect(w.plan.kitsForThis[m]).toBeLessThanOrEqual(k[m] * (1 + 1e-6));
        }
      }
    }
  }, 60_000);
});

describe("the chance to finish this one", () => {
  it("is the same for the same input", () => {
    const r = ask("SR", 7, 1200, 15, kits(200, 40, 20));
    expect(plan(r).chance).toBe(plan(r).chance);
  });

  it("agrees with the exact chance where it is easy to work out", () => {
    // SSR kits only, from 14: a super success is certain
    expect(plan(ask("SR", 14, 0, 15, kits(0, 0, 10))).chance).toBe(1);
    // one upgrade with an R kit from 14/0: 10%
    expect(plan(ask("SR", 14, 0, 15, kits(10, 0, 0))).chance).toBeCloseTo(0.1, 1);
    // three with SR kits: 1 - 0.55^3 = 83.4%
    expect(plan(ask("SR", 14, 0, 15, kits(0, 30, 0))).chance).toBeCloseTo(0.834, 1);
  });

  it("goes on with the other kits when one runs out", () => {
    // 10 SSR kits alone rarely finish from 11; a pile of R kits always does in the end
    expect(plan(ask("SR", 11, 0, 15, kits(0, 0, 10))).chance).toBeLessThan(0.4);
    expect(plan(ask("SR", 11, 0, 15, kits(3000, 0, 10))).chance).toBe(1);
  });

  it("rises with the stock", () => {
    const at = (k: number) => plan(ask("SR", 0, 0, 15, kits(300 * k, 70 * k, 40 * k))).chance;
    expect(at(0.5)).toBeLessThan(at(1));
    expect(at(1)).toBeLessThan(at(1.5));
    expect(at(1.5)).toBeLessThan(at(2));
  });
});

describe("the table", () => {
  const rows = (item: Item, target: Target, k: Request["kits"]) => table(ask(item, 0, 0, target, k)).map((c) => percents(c.scores));

  // from lp_check.py --scores: the kits' prices are the LP's own dual values, the rest is worked out there
  it.each(LP_TABLES)("$item item to $target with $stock: the linear program's scores", ({ item, target, stock, cells }) => {
    const [R, SR, SSR] = stock.split("/").map(Number);
    const t = table(ask(item, 0, 0, target, kits(R, SR, SSR)));
    for (const [level, from, ...want] of cells) {
      const cell = t.find((c) => c.level === level && c.from === from)!;
      MATERIALS.forEach((m, k) => {
        if (want[k] === null) expect(cell.scores[m]).toBeNull();
        else expect(cell.scores[m]).toBeCloseTo(want[k], 4);
      });
    }
  });

  it.each([["SR", 3, 1000], ["R", 2, 500]] as const)("%s item: %i cells a level, the best at 1 and none above", (item, cells, exp) => {
    for (const target of TARGETS) for (const k of [DEFAULT_KITS, kits(0, 40, 20), kits(500, 500, 500), kits(4000, 400, 150)]) {
      const t = table(ask(item, 0, 0, target, k));
      expect(t).toHaveLength(target * cells);
      expect(t[1]).toMatchObject({ level: 0, from: exp, to: exp * 2 });
      for (const c of t) {
        expect(Math.max(...MATERIALS.map((m) => c.scores[m] ?? 0))).toBeCloseTo(1, 9);
        for (const m of MATERIALS) expect(c.scores[m] === null).toBe(k[m] < 10);
        expect(topKits(c.scores).length).toBeGreaterThan(0);
      }
    }
  });

  it("scores the kits a plan mixes at 1, at the item's exact EXP", () => {
    // in every state, with this stock's prices: the best is exactly 1, before any rounding
    for (const item of ITEMS) for (let level = 0; level < 15; level++) for (let exp = 0; exp < RULES[item].exp_per_level; exp += 300) {
      const now = plan(ask(item, level, exp, 15, kits(500, 300, 100))).now;
      expect(Math.max(...MATERIALS.map((m) => now[m]!))).toBeCloseTo(1, 6);
    }
  }, 60_000);

  it("leaves out a kit the player has fewer than 10 of", () => {
    expect(rows("SR", 15, kits(300, 70, 9)).every((r) => r.SSR === null && r.R !== null)).toBe(true);
    expect(rows("SR", 5, kits(0, 0, 100)).every((r) => r.SSR === 100 && r.R === null)).toBe(true);
  });

  it("reads the marks off the whole percentages", () => {
    expect([100, MARKS.best, MARKS.best - 1, MARKS.good, MARKS.good - 1, MARKS.usable, MARKS.usable - 1, 0].map(markOf))
      .toEqual(["best", "best", "good", "good", "usable", "usable", "avoid", "avoid"]);
    // 96.5% shows as 97%, so its mark is 97%'s
    expect(percents({ R: 1, SR: 0.965, SSR: null })).toEqual({ R: 100, SR: 97, SSR: null });
    expect(topKits({ R: 0.996, SR: 1, SSR: 0.99 })).toEqual(["R", "SR"]);
  });
});

describe("recording a result", () => {
  const r = ask("SR", 4, 2900, 15, kits(20, 5, 10));
  it("a normal result adds EXP, and a milestone drops what is left over", () => {
    expect(record(r, "R", "normal")).toEqual({ start: { level: 5, exp: 0 }, kits: kits(10, 5, 10) });
    expect(record(ask("SR", 3, 2900, 15, kits(10, 0, 0)), "R", "normal")!.start).toEqual({ level: 4, exp: 100 });
  });
  it("a super success jumps to the next milestone", () => {
    expect(record(r, "SSR", "super")).toEqual({ start: { level: 5, exp: 0 }, kits: kits(20, 5, 0) });
    expect(record(ask("SR", 12, 0, 15, kits(10, 0, 0)), "R", "super")!.start).toEqual({ level: 15, exp: 0 });
  });
  it("needs 10 kits and an unfinished item", () => {
    expect(record(r, "SR", "normal")).toBeNull();
    expect(record(ask("SR", 5, 0, 5, kits(10, 0, 0)), "R", "normal")).toBeNull();
  });
});
