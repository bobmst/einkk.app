// The collection planner's numbers against three independent references: SHIKI1255's own planner,
// scipy's linear programming (the "LP" values, 2026-12-30), and the averages players publish.
import { describe, expect, it } from "vitest";
import {
  DEFAULT_KITS, MARKS, MATERIALS, exactScores, plan, recordRun, rowOf, runOf, table, work,
  type Cell, type Material, type Request, type Row,
} from "./plan";
import LP from "./lp-scores.json";
import { ITEMS, MAX_LEVEL, RULES, TARGETS, type Item, type Target } from "./rules";

const kits = (R: number, SR: number, SSR: number) => ({ R, SR, SSR });
const ask = (item: Item, level: number, exp: number, target: Target, k: Request["kits"]): Request =>
  ({ item, start: { level, exp }, target, kits: k });
const total = (a: Request["kits"]) => a.R + a.SR + a.SSR;

/** level, EXP from, then R, SR, SSR; null for a kit the stock hasn't got. Written by lp_check.py --scores --json. */
const LP_TABLES = LP as { item: Item; target: Target; stock: string; cells: number[][] }[];

/** One best mark, on the plan's kit, at 100%, and nothing else that high. */
function oneBest({ pct, mark, main }: Row) {
  expect(MATERIALS.filter((m) => mark[m] === "best")).toEqual([main]);
  expect(MATERIALS.filter((m) => pct[m] === 100)).toEqual([main]);
}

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
  }, 60_000);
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
    for (const x of [w.plan.now, ...w.table]) {
      expect(x).toMatchObject({ main: "R", pct: { R: 100, SR: null, SSR: null }, mark: { R: "best", SR: null, SSR: null } });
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
        expect(w.plan.now!.main).toBe(w.plan.kit);
        expect(w.plan.run[0].kit).toBe(w.plan.kit);
        [w.plan.now!, ...w.table].forEach(oneBest);
        expect(w.plan.chance).toBeGreaterThanOrEqual(0);
        expect(w.plan.chance).toBeLessThanOrEqual(1);
        for (const m of MATERIALS) {
          expect(w.plan.now!.pct[m] === null).toBe(k[m] < 10);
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
  // from lp_check.py --scores: the kits' prices are the LP's own dual values, the rest is worked out there
  it.each(LP_TABLES)("$item item to $target with $stock: the linear program's scores", ({ item, target, stock, cells }) => {
    const [R, SR, SSR] = stock.split("/").map(Number);
    const request = ask(item, 0, 0, target, kits(R, SR, SSR)), t = table(request), scores = exactScores(request).cells;
    for (const [level, from, ...want] of cells) {
      const c = t.findIndex((x) => x.level === level && x.from === from), top = Math.max(...MATERIALS.map((m) => scores[c][m] ?? 0));
      MATERIALS.forEach((m, k) => {
        if (want[k] === null) expect(scores[c][m]).toBeNull();
        else expect(scores[c][m]! / top).toBeCloseTo(want[k], 4);
      });
    }
  });

  it.each([["SR", 3, 1000], ["R", 2, 500]] as const)("%s item: %i cells a level, one best mark in each", (item, cells, exp) => {
    for (const target of TARGETS) for (const k of [DEFAULT_KITS, kits(0, 40, 20), kits(500, 500, 500), kits(4000, 400, 150)]) {
      const t = table(ask(item, 0, 0, target, k));
      expect(t).toHaveLength(target * cells);
      expect(t[1]).toMatchObject({ level: 0, from: exp, to: exp * 2 });
      for (const c of t) {
        oneBest(c);
        for (const m of MATERIALS) expect(c.pct[m] === null).toBe(k[m] < 10);
      }
    }
  });

  it("the plan's kit scores 1 at the item's exact EXP: never worse than another there", () => {
    for (const item of ITEMS) for (let level = 0; level < 15; level++) for (let exp = 0; exp < RULES[item].exp_per_level; exp += 300) {
      const request = ask(item, level, exp, 15, kits(500, 300, 100));
      const here = exactScores(request).states[(level * RULES[item].exp_per_level + exp) / 100];
      expect(here[plan(request).kit!], `${item} ${level}/${exp}`).toBeCloseTo(1, 6);
      expect(Math.max(...MATERIALS.map((m) => here[m]!))).toBeCloseTo(1, 6);
    }
  }, 60_000);

  it("leaves out a kit the player has fewer than 10 of", () => {
    const pcts = (target: Target, k: Request["kits"]) => table(ask("SR", 0, 0, target, k)).map((c) => c.pct);
    expect(pcts(15, kits(300, 70, 9)).every((r) => r.SSR === null && r.R !== null)).toBe(true);
    expect(pcts(5, kits(0, 0, 100)).every((r) => r.SSR === 100 && r.R === null)).toBe(true);
  });

  it("reads the marks off the whole percentages", () => {
    const at = (pct: number) => rowOf({ R: 1, SR: pct / 100, SSR: null }, "R").mark;
    expect([99, MARKS.good, MARKS.good - 1, MARKS.usable, MARKS.usable - 1, 0].map((x) => at(x).SR))
      .toEqual(["good", "good", "usable", "usable", "avoid", "avoid"]);
    // 89.6% shows as 90%, so its mark is 90%'s
    expect(rowOf({ R: 1, SR: 0.896, SSR: null }, "R")).toEqual({ main: "R", pct: { R: 100, SR: 90, SSR: null }, mark: { R: "best", SR: "good", SSR: null } });
    // the plan's kit is the only best, also where another is worth as much, or more over the whole cell
    expect(rowOf({ R: 1, SR: 0.998, SSR: 0.5 }, "SR")).toEqual({ main: "SR", pct: { R: 99, SR: 100, SSR: 50 }, mark: { R: "good", SR: "best", SSR: "avoid" } });
  });
});

/** Items a stock is good for when every upgrade, from level 0, takes the best kit of its cell. */
function following(item: Item, k: Request["kits"], cells: Cell[]): number {
  const { exp_per_level: per, materials } = RULES[item], width = cells[0].to;
  const visits = new Map<number, number>([[0, 1]]), uses = kits(0, 0, 0);
  for (let at = 0; at < MAX_LEVEL * per; at += 100) {        // `at`: the EXP from level 0
    const here = visits.get(at) ?? 0, level = Math.floor(at / per), milestone = (Math.floor(level / 5) + 1) * 5 * per;
    if (!here) continue;
    const kit: Material = cells[Math.floor(at / width)].main, { success_rates, exp_per_action } = materials[kit];
    uses[kit] += here;
    const add = (to: number, p: number) => visits.set(to, (visits.get(to) ?? 0) + here * p);
    add(milestone, success_rates[level]);
    add(Math.min(milestone, at + exp_per_action), 1 - success_rates[level]);
  }
  return Math.min(...MATERIALS.filter((m) => uses[m] > 0).map((m) => k[m] / 10 / uses[m]));
}

describe("a player who always takes the best mark", () => {
  // worked out on their own by the design's check.mjs, 2026-12-30
  it.each([
    ["SR", [300, 70, 40], 1.009, 0.876],
    ["SR", [6000, 2000, 1000], 24.326, 22.64],
    ["SR", [2000, 500, 100], 5.323, 5.263],
    ["R", [300, 70, 40], 4.429, 3.724],
  ] as const)("%s item with %j: the plan %f, the table %f", (item, [r, sr, ssr], best, table) => {
    const k = kits(r, sr, ssr), w = work(ask(item, 0, 0, 15, k));
    expect(w.plan.count).toBeCloseTo(best, 3);
    expect(following(item, k, w.table)).toBeCloseTo(table, 3);
  });
});

describe("recording results", () => {
  const after = (r: Request, only: Material | null, n: number, result: "normal" | "super") => recordRun(r, runOf(r, only), n, result);
  const r = ask("SR", 7, 1200, 15, kits(300, 70, 40));

  it("by plan takes the plan's kit at each step", () => {
    const run = runOf(r, null);
    expect(plan(r).run).toEqual(run);                         // the worker's own copy
    expect(run.slice(0, 3).map((s) => s.kit)).toEqual(["SR", "SR", "R"]);
    expect(after(r, null, 3, "normal")).toEqual({ start: { level: 7, exp: 2400 }, kits: kits(290, 50, 40) });
  });
  it("one kit only, the last a super success: on to the next milestone, the rest dropped", () => {
    expect(after(r, "R", 5, "super")).toEqual({ start: { level: 10, exp: 0 }, kits: kits(250, 70, 40) });
    expect(after(ask("SR", 12, 0, 15, kits(10, 0, 0)), "R", 1, "super")!.start).toEqual({ level: 15, exp: 0 });
    expect(after(ask("SR", 3, 0, 5, kits(10, 0, 0)), "R", 1, "super")!.start).toEqual({ level: 5, exp: 0 });
  });
  it("a normal result that reaches a milestone drops what is left over", () => {
    expect(after(ask("R", 4, 900, 15, kits(60, 5, 0)), "R", 1, "normal")).toEqual({ start: { level: 5, exp: 0 }, kits: kits(50, 5, 0) });
    expect(after(ask("SR", 3, 2900, 15, kits(10, 0, 0)), "R", 1, "normal")!.start).toEqual({ level: 4, exp: 100 });
  });
  it("stops at the next milestone, and when the kits run out", () => {
    const run = runOf(r, null);
    expect(run.at(-1)!.to).toEqual({ level: 10, exp: 0 });
    expect(runOf(r, "SSR")).toHaveLength(4);                  // all 40 kits
    expect(runOf(r, "SR").at(-1)!.to).toEqual({ level: 8, exp: 1700 });       // all 70: 3,500 EXP
    expect([0, 1.5, 5].map((n) => after(r, "SSR", n, "normal"))).toEqual([null, null, null]);
    expect(runOf(ask("SR", 7, 1200, 15, kits(20, 0, 0)), "SR")).toEqual([]);
    for (const only of [null, ...MATERIALS]) {
      expect(runOf(ask("SR", 5, 0, 5, kits(10, 10, 10)), only)).toEqual([]);  // at the target
      expect(runOf(ask("SR", 5, 0, 15, kits(9, 9, 9)), only)).toEqual([]);
    }
  });
  it("by plan goes on with the other kits when the plan's runs out", () => {
    const run = runOf(ask("SR", 10, 0, 15, kits(30, 10, 20)), null);
    expect(run).toHaveLength(6);
    expect(run.filter((s) => s.kit === "SSR")).toHaveLength(2);
  });
});
