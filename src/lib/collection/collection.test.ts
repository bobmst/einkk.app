// The collection planner's numbers against three independent references: SHIKI1255's own planner,
// scipy's linear programming (the "LP" values, 2026-12-31), and the averages players publish.
import { describe, expect, it } from "vitest";
import {
  MARKS, MATERIALS, exactScores, kitsNow, plan, pricesOf, recordRun, rowOf, runOf, table, work,
  type Material, type Request, type Row,
} from "./plan";
import LP from "./lp-scores.json";
import { ITEMS, MAX_LEVEL, RULES, TARGETS, type Item, type Target } from "./rules";

const kits = (R: number, SR: number, SSR: number) => ({ R, SR, SSR });
const ask = (item: Item, level: number, exp: number, target: Target, k: Request["kits"]): Request =>
  ({ item, start: { level, exp }, target, kits: k });
const total = (a: Request["kits"]) => a.R + a.SR + a.SSR;

/** Level, EXP from, then the scores of R, SR and SSR there. Written by lp_check.py --tables. */
const LP_TABLES = LP as { item: Item; stock: string; prices: number[]; cells: number[][] }[];
/** What the site owner has; most numbers below are for it. */
const OWNER = kits(424, 436, 293);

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

describe("how many items a stock can finish, one kit only, 0 to 15", () => {
  // upgrades (10 kits each) one item takes on average
  it.each([
    ["SR", "R", 86.06], ["SR", "SR", 26.7], ["SR", "SSR", 11.72],
    ["R", "R", 17.01], ["R", "SR", 5.74], ["R", "SSR", 3],
  ] as const)("%s item with %s kits: %f", (item, kit, uses) => {
    const p = plan(ask(item, 0, 0, 15, { ...kits(0, 0, 0), [kit]: 5000 }));
    expect(500 / p.count).toBeCloseTo(uses, 2);
    expect(p.kit).toBe(kit);
  });
});

describe("how many items a stock can finish", () => {
  it.each([
    ["SR", 0, 0, 15, [6000, 2000, 1000], 24.326047],     // SHIKI1255's planner: 24.33
    ["SR", 0, 0, 15, [3000, 1000, 500], 12.163024],
    ["SR", 0, 0, 15, [2000, 500, 100], 5.322698],        // 5.32
    ["SR", 0, 0, 15, [500, 500, 500], 7.001487],
    ["SR", 7, 1200, 15, [300, 70, 40], 1.733684],
    ["SR", 7, 1200, 15, [2000, 500, 100], 9.044879],
    ["SR", 7, 1200, 15, [0, 0, 200], 3.089233],
    ["SR", 7, 1200, 15, [100, 30, 10], 0.56832],
    ["SR", 7, 1200, 10, [300, 70, 40], 5.844924],
    ["SR", 14, 0, 15, [300, 70, 40], 11.173461],
    ["SR", 14, 0, 15, [6000, 2000, 1000], 272.574712],
    ["SR", 14, 0, 15, [50, 10, 0], 1.114728],
    ["SR", 14, 0, 15, [40, 0, 0], 0.503709],
    ["SR", 3, 500, 5, [300, 0, 0], 3.628535],
    ["R", 0, 0, 15, [300, 70, 40], 4.428675],
    ["R", 7, 400, 15, [300, 70, 40], 7.449747],
    ["R", 7, 400, 15, [60, 0, 0], 0.596168],
    ["R", 10, 0, 15, [2000, 500, 100], 66.934327],
    ["R", 2, 300, 10, [100, 30, 10], 2.579575],
  ] as const)("%s item %i/%i to %i with %j: LP %f", (item, level, exp, target, [r, sr, ssr], lp) => {
    expect(plan(ask(item, level, exp, target, kits(r, sr, ssr))).count).toBeCloseTo(lp, 5);
  });

  it("every item starts where this one is: twice the stock finishes twice as many", () => {
    for (const [item, level, exp] of [["SR", 14, 0], ["SR", 7, 1200], ["R", 7, 400]] as const) {
      const at = (k: number) => plan(ask(item, level, exp, 15, kits(300 * k, 70 * k, 40 * k)));
      expect(at(2).count).toBeCloseTo(at(1).count * 2, 6);
    }
  });
});

describe("the prices", () => {
  it.each(LP_TABLES)("$item item with $stock: the linear program's", ({ stock, prices }) => {
    const [R, SR, SSR] = stock.split("/").map(Number);
    pricesOf(kits(R, SR, SSR)).forEach((p, k) => expect(p).toBeCloseTo(prices[k], 5));
  });

  it("come from the whole tens of the stock and three months of income", () => {
    expect(pricesOf(kits(429, 439, 299))).toEqual(pricesOf(kits(420, 430, 290)));
    // nothing in stock: the income's own ratio, the study's long-term prices
    expect(pricesOf(kits(9, 9, 9)).map((p) => p.toFixed(3))).toEqual(["1.000", "3.144", "7.475"]);
  });

  it.each([[999999, 0, 0], [0, 999999, 0], [0, 0, 999999], [999999, 999999, 999999], [0, 0, 0]])("%i/%i/%i: all above 0", (R, SR, SSR) => {
    for (const p of pricesOf(kits(R, SR, SSR))) expect(p).toBeGreaterThan(0.1);
  });
});

describe("the owner's stock, an SR item to 15", () => {
  // counts are SHIKI1255's planner's and scipy's; percentages the study's (pct_table.md, +3 months), 2026-12-31
  it.each([
    [5, 0, "SR", 6.415204, 40, [95, 100, 98]], [5, 2000, "R", 6.913755, 50, [100, 98, 94]],
    [8, 0, "SSR", 9.047114, 10, [82, 96, 100]], [11, 0, "SSR", 16.576549, 30, [56, 91, 100]],
    [14, 0, "SR", 54.994659, 40, [71, 100, 91]],
  ] as const)("from %i/%i: %s, %f items, %i kits now", (level, exp, kit, count, now, [R, SR, SSR]) => {
    const w = work(ask("SR", level, exp, 15, OWNER));
    expect(w.plan.kit).toBe(kit);
    expect(w.plan.count).toBeCloseTo(count, 5);
    expect(kitsNow(w.plan.run)).toBe(now);
    expect(w.plan.now!.pct).toEqual({ R, SR, SSR });
    expect(w.table[level * 3 + Math.floor(exp / 1000)]).toMatchObject({ level, ...w.plan.now });
  });

  it("has one table, wherever the item is and whatever its target", () => {
    const at = (level: number, exp: number, target: Target) => table(ask("SR", level, exp, target, OWNER));
    const a = at(5, 0, 15), b = at(11, 1300, 15);
    const own = [5 * 3, 11 * 3 + 1];
    a.forEach((c, i) => { if (!own.includes(i)) expect(b[i]).toEqual(c); });
    expect(at(0, 0, 10)).toEqual(at(0, 0, 15).slice(0, 30));
  });

  it("the item's own row is at its exact EXP, the others at the EXP they start from", () => {
    const w = work(ask("SR", 5, 2500, 15, OWNER)), scores = exactScores(ask("SR", 5, 2500, 15, OWNER));
    expect(w.table[17].pct).toEqual(rowOf(scores[5 * 30 + 25], "SR").pct);
    expect(w.table[16].pct).toEqual(rowOf(scores[5 * 30 + 10], "SR").pct);
  });

  it("two kits worth the same: the lower rarity, and the other shows 99%", () => {
    const { now, kit } = plan(ask("SR", 6, 0, 15, OWNER)), s = exactScores(ask("SR", 6, 0, 15, OWNER))[6 * 30];
    expect([s.SR, s.SSR]).toEqual([expect.closeTo(1, 9), expect.closeTo(1, 9)]);
    expect(kit).toBe("SR");
    expect(now).toMatchObject({ main: "SR", pct: { SR: 100, SSR: 99 }, mark: { SR: "best", SSR: "good" } });
  });
});

describe("when the best kit has run out", () => {
  // SR item at 5/0 without SR kits: R wastes 2.4% of its worth, SSR 0.9% of one 7 times as high
  const short = ask("SR", 5, 0, 15, kits(420, 0, 290));

  it("the next is the one that wastes least, not the one with the highest percentage", () => {
    const { kit, now, run } = plan(short), s = exactScores(short)[5 * 30], p = pricesOf(short.kits);
    expect([s.R, s.SSR].map((x) => (x * 100).toFixed(2))).toEqual(["97.63", "99.12"]);
    expect((1 - s.R) * p[0]).toBeCloseTo(0.024, 3);
    expect((1 - s.SSR) * p[2]).toBeCloseTo(0.063, 2);
    expect(kit).toBe("R");
    expect(now).toEqual({ main: "R", pct: { R: 98, SR: null, SSR: 99 }, mark: { R: "best", SR: null, SSR: "good" } });
    expect(run[0].kit).toBe("R");
  });

  it("the other rows still show every kit, as if there were enough", () => {
    table(short).forEach((c, i) => {
      if (i === 15) return;
      oneBest(c);
      for (const m of MATERIALS) expect(c.pct[m]).not.toBeNull();
    });
  });
});

describe("the edges", () => {
  it.each(ITEMS)("%s item: no kits, or fewer than 10 of each", (item) => {
    for (const k of [kits(0, 0, 0), kits(9, 9, 9)]) {
      const w = work(ask(item, 3, 0, 15, k));
      expect(w.plan).toMatchObject({ state: "no-kits", count: 0, chance: 0 });
      expect(w.plan).toMatchObject({ kit: null, now: null, run: [] });
      w.table.forEach(oneBest);                            // three months of income alone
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
    for (const x of [w.plan.now, w.table[33]]) {
      expect(x).toMatchObject({ main: "R", pct: { SR: null, SSR: null }, mark: { R: "best", SR: null, SSR: null } });
    }
    expect(w.plan.run.every((s) => s.kit === "R")).toBe(true);
  });

  it.each(ITEMS)("%s item: every start, target and kind of stock gives a plan", (item) => {
    const stocks = [kits(300, 70, 40), kits(999999, 999999, 999999), kits(999999, 10, 10), kits(10, 0, 999999),
      kits(0, 40, 0), kits(10, 10, 10)];
    for (const target of TARGETS) for (let level = 0; level < target; level++) for (const k of stocks) {
      for (const exp of [0, RULES[item].exp_per_level - 100]) {
        const w = work(ask(item, level, exp, target, k));
        expect(w.plan.state).toBe("ok");
        expect(w.plan.count).toBeGreaterThan(0);
        expect(w.plan.now!.main).toBe(w.plan.kit);
        expect(w.plan.run[0].kit).toBe(w.plan.kit);
        const own = w.table.findIndex((c) => c.level === level && exp >= c.from && exp < c.to);
        w.table.forEach((c, i) => { if (i !== own) oneBest(c); });
        expect(MATERIALS.filter((m) => w.plan.now!.mark[m] === "best")).toEqual([w.plan.kit]);
        expect(w.plan.chance).toBeGreaterThanOrEqual(0);
        expect(w.plan.chance).toBeLessThanOrEqual(1);
        for (const m of MATERIALS) {
          expect(w.plan.now!.pct[m] === null).toBe(k[m] < 10);
          expect(w.plan.kitsForThis[m]).toBeGreaterThanOrEqual(0);
          if (w.plan.chance === 1) expect(w.plan.kitsForThis[m]).toBeLessThanOrEqual(k[m] + 1e-9);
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

  it.each<[string, Item, number, number, Target, Request["kits"], boolean, number]>([
    // never: fewer upgrades than milestones ahead. One more, and luck alone can do it
    ["two upgrades, three milestones", "SR", 0, 0, 15, kits(20, 0, 0), true, 0],
    ["three super successes, 0.00095%", "SR", 0, 0, 15, kits(30, 0, 0), false, 0],
    ["one upgrade, two milestones", "SR", 0, 0, 10, kits(0, 10, 9), true, 0],
    ["one upgrade, one milestone", "SR", 0, 0, 5, kits(10, 0, 0), false, 0.036],
    ["an R item, one short", "R", 0, 0, 15, kits(10, 10, 9), true, 0],
    ["an R item, 0.4%", "R", 0, 0, 15, kits(30, 0, 0), false, 0.004],
    // always: with R kits alone a level is 15 normal upgrades (an R item's 5), so 225 (75) can't fail and 224 (74) can
    ["225 R kits' upgrades", "SR", 0, 0, 15, kits(2250, 0, 0), true, 1],
    ["224", "SR", 0, 0, 15, kits(2240, 0, 0), false, 1],
    ["to 10: 150", "SR", 0, 0, 10, kits(1500, 0, 0), true, 1],
    ["to 10: 149", "SR", 0, 0, 10, kits(1490, 0, 0), false, 1],
    ["to 5, an R item: 25", "R", 0, 0, 5, kits(250, 0, 0), true, 1],
    ["to 5, an R item: 24", "R", 0, 0, 5, kits(240, 0, 0), false, 1],
    ["an R item's SSR kits always succeed", "R", 0, 0, 15, kits(0, 0, 30), true, 1],
    // the site owner's stock, and smaller ones where every simulated run finishes but bad luck can still empty them
    ["the owner's", "SR", 5, 0, 15, OWNER, true, 1],
    ["the owner's, from the start", "SR", 0, 0, 15, OWNER, true, 1],
    ["about half of it", "SR", 5, 0, 15, kits(200, 200, 100), false, 1],
    ["nothing to do", "SR", 15, 0, 15, kits(0, 0, 0), true, 1],
    ["no kits", "SR", 5, 0, 15, kits(9, 9, 9), true, 0],
  ])("is certain only when no luck can change it: %s", (_, item, level, exp, target, k, certain, chance) => {
    const p = plan(ask(item, level, exp, target, k));
    expect(p.certain).toBe(certain);
    if (certain) expect(p.chance).toBe(chance);
    else expect(Math.abs(p.chance - chance)).toBeLessThan(0.015);
  });

  it("is certain exactly when a plain search of every result says so", () => {
    for (const r of [
      ask("SR", 11, 0, 15, kits(0, 110, 50)), ask("SR", 11, 0, 15, kits(60, 120, 70)), ask("SR", 7, 1200, 10, kits(150, 30, 20)),
      ask("SR", 7, 1200, 10, kits(150, 40, 40)), ask("SR", 2, 1300, 5, kits(20, 70, 30)), ask("SR", 2, 1300, 5, kits(20, 50, 10)),
      ask("R", 1, 200, 15, kits(0, 192, 0)), ask("R", 3, 400, 10, kits(60, 40, 20)), ask("R", 3, 400, 10, kits(30, 30, 0)), ask("R", 6, 0, 10, kits(0, 10, 0)),
    ]) {
      const { milestones, materials, exp_per_level } = RULES[r.item], price = pricesOf(r.kits), scores = exactScores(r), per = exp_per_level / 100;
      const seen = new Map<string, [boolean, boolean]>();
      const search = (at: number, left: number[]): [always: boolean, ever: boolean] => {
        if (at >= r.target * per) return [true, true];
        if (left.every((n) => !n)) return [false, false];
        const key = `${at} ${left}`, known = seen.get(key), level = Math.floor(at / per);
        if (known) return known;
        const waste = (k: number) => (1 - scores[at][MATERIALS[k]]) * price[k];
        const kit = [0, 1, 2].filter((k) => left[k]).reduce((a, b) => (waste(b) < waste(a) - 1e-7 ? b : a));
        const rest = left.map((n, k) => n - Number(k === kit)), { exp_per_action: exp, success_rates: rates } = materials[MATERIALS[kit]];
        const good = search(milestones.find((m) => m > level)! * per, rest);
        const bad = rates[level] < 1 ? search(Math.min(at + exp / 100, (level + 1) * per), rest) : good;
        const both: [boolean, boolean] = [good[0] && bad[0], good[1] || bad[1]];
        seen.set(key, both);
        return both;
      };
      const [always, ever] = search(r.start.level * per + r.start.exp / 100, MATERIALS.map((m) => Math.floor(r.kits[m] / 10)));
      const { chance, certain } = plan(r);
      expect([certain && chance === 1, certain && chance === 0]).toEqual([always, !ever]);
    }
  });

  it("rises with the stock", () => {
    const at = (k: number) => plan(ask("SR", 0, 0, 15, kits(300 * k, 70 * k, 40 * k))).chance;
    expect(at(0.5)).toBeLessThan(at(1));
    expect(at(1)).toBeLessThan(at(1.5));
    expect(at(1.5)).toBeLessThan(at(2));
  });
});

describe("the average use", () => {
  it("is what a player who takes the best kit everywhere uses, worked out forwards", () => {
    for (const [item, level, exp, target] of [["SR", 5, 0, 15], ["SR", 11, 1300, 15], ["R", 0, 0, 15], ["R", 3, 700, 10]] as const) {
      const r = ask(item, level, exp, target, kits(9000, 9000, 9000)), s = exactScores(r), { exp_per_level, materials } = RULES[item];
      const per = exp_per_level / 100, end = target * per, here = new Float64Array(end + 1), uses = kits(0, 0, 0);
      here[level * per + exp / 100] = 1;
      for (let i = 0; i < end; i++) {
        const lv = Math.floor(i / per), kit = MATERIALS.find((m) => s[i][m] > 1 - 1e-6)!, p = materials[kit].success_rates[lv];
        uses[kit] += here[i] * 10;
        here[Math.min(end, (Math.floor(lv / 5) + 1) * 5 * per)] += here[i] * p;
        here[Math.min((lv + 1) * per, i + materials[kit].exp_per_action / 100)] += here[i] * (1 - p);
      }
      expect(here[end]).toBeCloseTo(1, 9);
      for (const m of MATERIALS) expect(plan(r).kitsForThis[m], `${item} ${level}/${exp} ${m}`).toBeCloseTo(uses[m], 6);
    }
  });

  it("goes on with the next best kit when one runs out, and says what is missing when all do", () => {
    const at = (R: number, SR: number, SSR: number) => plan(ask("SR", 5, 0, 15, kits(R, SR, SSR)));
    expect(at(5000, 0, 0).kitsForThis).toMatchObject({ SR: 0, SSR: 0 });
    expect(at(5000, 0, 0).kitsForThis.R).toBeGreaterThan(300);
    const few = at(20, 0, 0);
    expect(few.chance).toBeLessThan(0.1);
    expect(total(few.kitsForThis)).toBeGreaterThan(100);
  });
});

describe("the table", () => {
  it.each(LP_TABLES)("$item item with $stock: the linear program's scores", ({ item, stock, cells }) => {
    const [R, SR, SSR] = stock.split("/").map(Number), scores = exactScores(ask(item, 0, 0, 15, kits(R, SR, SSR)));
    expect(cells).toHaveLength(item === "SR" ? 45 : 30);
    for (const [level, from, ...want] of cells) {
      const s = scores[(level * RULES[item].exp_per_level + from) / 100];
      MATERIALS.forEach((m, k) => expect(s[m], `${level}/${from} ${m}`).toBeCloseTo(want[k], 5));
    }
  });

  it.each([["SR", 3, 1000], ["R", 2, 500]] as const)("%s item: %i cells a level, one best mark in each", (item, cells, exp) => {
    for (const target of TARGETS) for (const k of [kits(0, 0, 0), kits(0, 40, 20), kits(500, 500, 500), kits(4000, 400, 150)]) {
      const t = table(ask(item, 0, 0, target, k));
      expect(t).toHaveLength(target * cells);
      expect(t[1]).toMatchObject({ level: 0, from: exp, to: exp * 2 });
      t.slice(1).forEach(oneBest);
    }
  });

  it("no kit is ever worth more than its price, and one always is", () => {
    for (const item of ITEMS) for (const k of [OWNER, kits(0, 0, 0), kits(3000, 100, 30)]) {
      for (const s of exactScores(ask(item, 0, 0, 15, k))) expect(Math.max(...MATERIALS.map((m) => s[m]))).toBeCloseTo(1, 9);
    }
  });

  it("reads the marks off the whole percentages", () => {
    const at = (pct: number) => rowOf({ R: 1, SR: pct / 100, SSR: 0 }, "R").mark;
    expect([99, MARKS.good, MARKS.good - 1, MARKS.usable, MARKS.usable - 1, 0].map((x) => at(x).SR))
      .toEqual(["good", "good", "usable", "usable", "avoid", "avoid"]);
    // 89.6% shows as 90%, so its mark is 90%'s
    expect(rowOf({ R: 1, SR: 0.896, SSR: 0.5 }, "R")).toEqual({ main: "R", pct: { R: 100, SR: 90, SSR: 50 }, mark: { R: "best", SR: "good", SSR: "avoid" } });
    // the kit to use is the only best, also where another is worth as much
    expect(rowOf({ R: 1, SR: 1, SSR: 0.5 }, "R").pct).toEqual({ R: 100, SR: 99, SSR: 50 });
  });
});

describe("recording results", () => {
  const after = (r: Request, only: Material | null, n: number, result: "normal" | "super") => recordRun(r, runOf(r, only), n, result);
  const r = ask("SR", 7, 1200, 15, kits(300, 70, 40));

  it("by plan is the kit to use now alone, as many times as it says", () => {
    // the game's repeats are all with one kit: SSR then SR here would be two runs
    const eight = ask("SR", 8, 0, 15, kits(374, 296, 283)), p = plan(eight);
    expect([p.kit, kitsNow(p.run)]).toEqual(["SSR", 10]);
    expect(p.run).toEqual([{ kit: "SSR", to: { level: 8, exp: 1000 } }]);
    const next = after(eight, null, 1, "normal")!;
    expect(next).toEqual({ start: { level: 8, exp: 1000 }, kits: kits(374, 296, 273) });
    expect(after(eight, null, 2, "normal")).toBeNull();
    expect(plan({ ...eight, ...next }).run).toEqual([{ kit: "SR", to: { level: 8, exp: 1500 } }, { kit: "SR", to: { level: 8, exp: 2000 } }]);

    const five = ask("SR", 5, 0, 15, OWNER);
    expect(plan(five).run.map((s) => s.kit)).toEqual(["SR", "SR", "SR", "SR"]);
    expect(after(five, null, 4, "normal")).toEqual({ start: { level: 5, exp: 2000 }, kits: kits(424, 396, 293) });
    expect(after(five, null, 3, "super")).toEqual({ start: { level: 10, exp: 0 }, kits: kits(424, 406, 293) });
    expect(after(five, null, 5, "normal")).toBeNull();
  });
  it("every record by plan takes one kit, the one to use now", () => {
    const stocks = [OWNER, kits(200, 10, 10), kits(0, 15, 29)];   // plenty of each, and two that run out of the best kit
    for (const item of ITEMS) stocks.forEach((k, j) => {
      for (const level of [0, 2, 5, 8, 10, 14]) {              // each stretch from its start and further on
        const exp = ((j * 3 + level) * 200) % RULES[item].exp_per_level, ahead = TARGETS.filter((x) => x > level);
        const at = ask(item, level, exp, ahead[(j + level) % ahead.length], k), run = runOf(at, null), { kit, run: shown } = plan(at);
        expect(shown).toEqual(run);                           // the worker's own copy
        expect(run.length).toBeGreaterThan(0);
        expect(run).toEqual(runOf(at, kit).slice(0, run.length));
        for (const result of ["normal", "super"] as const) run.forEach((_, i) => {
          const next = after(at, null, i + 1, result);
          if (run[i].certain && result === "normal") expect(next).toBeNull();
          else expect(next!.kits).toEqual({ ...k, [kit!]: k[kit!] - 10 * (i + 1) });
        });
      }
    });
  }, 60_000);
  it.each<[Item, number, Request["kits"], Material, number]>([
    ["SR", 14, kits(0, 0, 100), "SSR", 15], ["SR", 4, kits(0, 0, 100), "SSR", 5], ["SR", 9, kits(0, 0, 100), "SSR", 10],
    ["R", 14, kits(0, 40, 40), "SR", 15], ["R", 4, kits(0, 100, 0), "SR", 5], ["R", 9, kits(0, 100, 0), "SR", 10],
    ["R", 0, kits(0, 0, 100), "SSR", 5],
  ])("one upgrade that always succeeds is the whole run: %s item at %i", (item, level, k, kit, to) => {
    const at = ask(item, level, 0, 15, k), p = plan(at);
    expect([p.kit, kitsNow(p.run)]).toEqual([kit, 10]);
    expect(p.run).toEqual([{ kit, to: { level: to, exp: 0 }, certain: true }]);
    expect(runOf(at, kit)).toEqual(p.run);
    expect(after(at, null, 1, "super")).toEqual({ start: { level: to, exp: 0 }, kits: { ...k, [kit]: k[kit] - 10 } });
    expect(after(at, null, 1, "normal")).toBeNull();
    expect(after(at, null, 2, "super")).toBeNull();
  });
  it("no run treats a certain success as a normal result: every phase, EXP, item, kit and target", () => {
    for (const item of ITEMS) for (const m of MATERIALS) for (const target of TARGETS) for (let level = 0; level < target; level++) {
      const { milestones, materials, exp_per_level: full } = RULES[item], { exp_per_action: gain, success_rates: rates } = materials[m];
      for (let exp = 0; exp < full; exp += 100) for (const kitsOf of [10, 30, 9990]) {
        const at = ask(item, level, exp, target, { ...kits(0, 0, 0), [m]: kitsOf }), run = runOf(at, m), stone = milestones.find((x) => x > level)!;
        const sup = after(at, m, run.length, "super")!, normal = after(at, m, run.length, "normal");
        expect(sup).toEqual({ start: { level: stone, exp: 0 }, kits: { ...at.kits, [m]: kitsOf - 10 * run.length } });
        if (rates[level] === 1) {
          expect(run).toEqual([{ kit: m, to: { level: stone, exp: 0 }, certain: true }]);
          expect(normal).toBeNull();
        } else {
          const needed = Math.ceil((full - exp) / gain), n = Math.min(needed, kitsOf / 10);
          expect(run).toHaveLength(n);
          expect(run.some((s) => s.certain)).toBe(false);
          expect(normal!.start).toEqual(n === needed ? { level: level + 1, exp: 0 } : { level, exp: exp + n * gain });
        }
      }
    }
  }, 60_000);
  it("the owner's example: 15 R kits all normal, or a super success on the 7th", () => {
    const many = ask("SR", 5, 0, 15, kits(500, 300, 100));
    expect(after(many, "R", 15, "normal")).toEqual({ start: { level: 6, exp: 0 }, kits: kits(350, 300, 100) });
    expect(after(many, "R", 7, "super")).toEqual({ start: { level: 10, exp: 0 }, kits: kits(430, 300, 100) });
  });
  it("from 9 to 10, by a normal result and by a super success", () => {
    const nine = ask("SR", 9, 2000, 15, OWNER);
    expect(after(nine, "SR", 2, "normal")!.start).toEqual({ level: 10, exp: 0 });
    expect(after(nine, "SSR", 1, "normal")).toBeNull();       // an SSR kit always succeeds here
    expect(after(nine, "SSR", 1, "super")!.start).toEqual({ level: 10, exp: 0 });
    expect(after(nine, "R", 1, "super")!.start).toEqual({ level: 10, exp: 0 });
    expect(after(nine, "R", 1, "normal")!.start).toEqual({ level: 9, exp: 2200 });
    expect(runOf(nine, null).at(-1)!.to).toEqual({ level: 10, exp: 0 });
    // the advice follows: 10 is a new stretch
    expect(plan({ ...nine, start: { level: 10, exp: 0 } }).now).not.toEqual(plan(nine).now);
  });
  it("one kit only, the last a super success: on to the next milestone, the rest dropped", () => {
    expect(after(r, "R", 5, "super")).toEqual({ start: { level: 10, exp: 0 }, kits: kits(250, 70, 40) });
    expect(after(ask("SR", 12, 0, 15, kits(10, 0, 0)), "R", 1, "super")!.start).toEqual({ level: 15, exp: 0 });
    expect(after(ask("SR", 3, 0, 5, kits(10, 0, 0)), "R", 1, "super")!.start).toEqual({ level: 5, exp: 0 });
  });
  it("a normal result that reaches any phase drops what is left over", () => {
    const from = (item: Item, exp: number, only: Material) => after(ask(item, 5, exp, 15, kits(424, 436, 293)), only, 1, "normal")!.start;
    expect(from("SR", 2800, "SR")).toEqual({ level: 6, exp: 0 });
    expect(from("SR", 2500, "SSR")).toEqual({ level: 6, exp: 0 });
    expect(from("R", 800, "SR")).toEqual({ level: 6, exp: 0 });
    expect(from("R", 900, "R")).toEqual({ level: 6, exp: 0 });
    expect(after(ask("R", 4, 900, 15, kits(60, 5, 0)), "R", 1, "normal")).toEqual({ start: { level: 5, exp: 0 }, kits: kits(50, 5, 0) });
    expect(after(ask("SR", 3, 2900, 15, kits(10, 0, 0)), "R", 1, "normal")!.start).toEqual({ level: 4, exp: 0 });
  });
  it("stops at the next phase, as the game does, and when the kits run out", () => {
    const many = ask("SR", 5, 0, 15, kits(424, 436, 293));
    expect(MATERIALS.map((m) => runOf(many, m).length)).toEqual([15, 6, 3]);  // the game's own limits
    expect(MATERIALS.map((m) => runOf({ ...many, item: "R" }, m).length)).toEqual([5, 2, 1]);
    expect(runOf(r, "SSR").at(-1)!.to).toEqual({ level: 8, exp: 0 });
    expect(runOf(ask("SR", 7, 1200, 15, kits(0, 20, 0)), "SR").at(-1)!.to).toEqual({ level: 7, exp: 2200 });
    expect([0, 1.5, 3].map((n) => after(r, "SSR", n, "normal"))).toEqual([null, null, null]);
    expect(runOf(ask("SR", 7, 1200, 15, kits(20, 0, 0)), "SR")).toEqual([]);
    for (const only of [null, ...MATERIALS]) {
      expect(runOf(ask("SR", 5, 0, 5, kits(10, 10, 10)), only)).toEqual([]);  // at the target
      expect(runOf(ask("SR", 5, 0, 15, kits(9, 9, 9)), only)).toEqual([]);
    }
  });
  it("by plan stops when its kit runs out, and the next record has the next best", () => {
    const at = ask("SR", 11, 0, 15, kits(200, 10, 10)), run = runOf(at, null);
    expect(run.map((s) => s.kit)).toEqual(["SSR"]);
    expect(plan({ ...at, ...after(at, null, 1, "normal")! }).kit).toBe("SR");
  });
});
