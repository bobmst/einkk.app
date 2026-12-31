// The collection upgrade planner's numbers, worked out in the player's browser: which kit to use
// now, how many items a stock finishes on average, the chance to finish this one, and the table.
// The solver is SHIKI1255's (./solver, MIT). No request leaves the page.
import { ITEMS, KITS_PER_USE, MAX_LEVEL, RULES, type Item, type Target } from "./rules";
import { optimizeCapacity } from "./solver/optimizer";
import { createOracle } from "./solver/policy";
import { transitions, validateRequest } from "./solver/rules";
import { amounts, MATERIALS, type Amounts, type Material, type Solution, type State } from "./solver/types";

export { MATERIALS };
export type { Amounts, Material, State };

export interface Request {
  item: Item;
  start: State;
  target: Target;
  /** Kits, not upgrades. */
  kits: Amounts;
}

/**
 * The table's stock when the player gives none: 300 R, 70 SR and 40 SSR kits. It is what one SR item
 * takes on average from 0 to 15 under the chart players already share (NGA tid 40557391: 298 / 70 / 40),
 * so the table then answers the question that chart answers. Only the ratio matters.
 */
export const DEFAULT_KITS: Amounts = { R: 300, SR: 70, SSR: 40 };

/** How well each kit does its job somewhere, 1 for the most (see `scoresOf`); null for a kit with fewer than 10 left. */
export type Scores = Record<Material, number | null>;

/** The lowest percentages of the marks a kit gets when it isn't the plan's; below the last one it isn't advised. The only place they are set. */
export const MARKS = { good: 90, usable: 75 } as const;
export type Mark = "best" | "good" | "usable" | "avoid";

/** The kits somewhere, as the page shows them; null for a kit with fewer than 10 left. */
export interface Row {
  /** Whole percentages. */
  pct: Record<Material, number | null>;
  /** Read off the percentages, so the two views never disagree. */
  mark: Record<Material, Mark | null>;
  /** The kit the plan uses: the only "best", and the only 100%. */
  main: Material;
}

/**
 * Another kit can be worth as much here as the plan's. It still gets 99% at most: a player who takes
 * it wherever that is so runs out of it, and finishes fewer items.
 */
export function rowOf(scores: Scores, main: Material): Row {
  const pct = each((m) => (scores[m] === null ? null : m === main ? 100
    : Math.max(0, Math.min(99, Math.round((scores[m] / scores[main]!) * 100)))));
  const mark = (m: Material): Mark | null => {
    const x = pct[m];
    return x === null ? null : m === main ? "best" : x >= MARKS.good ? "good" : x >= MARKS.usable ? "usable" : "avoid";
  };
  return { pct, mark: perKit(mark), main };
}

const perKit = <T>(get: (m: Material) => T): Record<Material, T> => ({ R: get("R"), SR: get("SR"), SSR: get("SSR") });
const each = (get: (m: Material, k: number) => number | null): Scores => ({ R: get("R", 0), SR: get("SR", 1), SSR: get("SSR", 2) });

const oracles = Object.fromEntries(ITEMS.map((i) => [i, createOracle(RULES[i])])) as
  Record<Item, ReturnType<typeof createOracle>>;
const steps = (item: Item) => RULES[item].exp_per_level / RULES[item].exp_step;

export const usesOf = (kits: Amounts): Amounts => amounts((m) => Math.floor(kits[m] / KITS_PER_USE));

/**
 * The best plan for a stock, with the goal of SHIKI1255's planner: take as many items as possible, on
 * average, from where this one is to the target. Every item starts there, not at level 0, so the
 * count is only about items like this one, and twice the stock finishes twice as many.
 */
function solve({ item, start, target, kits }: Request): Solution {
  const request = { start, target, availableAttempts: usesOf(kits) };
  validateRequest(RULES[item], request);
  return optimizeCapacity(oracles[item], request);
}

/** Whether any kit is enough for one upgrade. */
export const hasUse = (kits: Amounts) => MATERIALS.some((m) => kits[m] >= KITS_PER_USE);

export interface Plan {
  state: "done" | "no-kits" | "ok";
  /** Items this stock finishes on average: each from where this one is. Below 1, it is short for this one. */
  count: number;
  /** What to use now; null when there is nothing to plan. */
  kit: Material | null;
  /** The kits at the item's exact EXP, `main` being `kit`; null when there is nothing to plan. */
  now: Row | null;
  /** The upgrades ahead by the plan: `runOf(request, null)`, already worked out. */
  run: Step[];
  /** Kits this item takes on average, start to target. */
  kitsForThis: Amounts;
  /** Chance that this stock finishes one item, 0 to 1 (about: see `finishChance`). */
  chance: number;
}

/** One upgrade that isn't a super success: the kit it takes, and where the item is after it. */
export interface Step { kit: Material; to: State }

/** The kits to use now: those of the run's first upgrades, up to where the plan changes kits or the phase ends. */
export function kitsNow(run: Step[]): number {
  const change = run.findIndex((s) => s.kit !== run[0].kit);
  return (change < 0 ? run.length : change) * KITS_PER_USE;
}

const NONE: Amounts = { R: 0, SR: 0, SSR: 0 };

/** What to use now and what the stock is good for. */
export const plan = (request: Request): Plan => work(request).plan;
/** The table alone (see `scoresOf` and `tableOf`). */
export const table = (request: Request): Cell[] => work(request).table;

export interface Work {
  plan: Plan;
  /** The item's own cell holds the kits at its exact EXP (`plan.now`), so it never disagrees with `plan.kit`. */
  table: Cell[];
}

/** Everything the page shows for one input, from one solve. */
export function work(request: Request): Work {
  const { item, start, target, kits } = request;
  if (start.level < target && hasUse(kits)) {
    const solution = solve(request), scores = scoresOf(request, solution), use = takenIn(request, solution);
    const at = oracles[item].index(start), kit = mainOf(use[at], scores[at]);
    const now = rowOf(scores[at], kit);
    const own = (c: Cell) => c.level === start.level && start.exp >= c.from && start.exp < c.to;
    return {
      plan: {
        state: "ok", count: solution.unit, kit, now,
        run: walk(request, (i, left) => planned(i, left, scores, use)),
        kitsForThis: amounts((m) => solution.perUnit[m] * KITS_PER_USE),
        chance: finishChance(request, solution),
      },
      table: tableOf(item, scores, use).map((c) => (own(c) ? { ...c, ...now } : c)),
    };
  }
  // nothing to plan: the table is for items from level 0, with this stock or the default one
  const other: Request = { item, target, start: { level: 0, exp: 0 }, kits: hasUse(kits) ? kits : DEFAULT_KITS };
  const solution = solve(other), done = start.level >= target;
  return {
    plan: { state: done ? "done" : "no-kits", count: 0, kit: null, now: null, run: [], kitsForThis: { ...NONE }, chance: done ? 1 : 0 },
    table: tableOf(item, scoresOf(other, solution), takenIn(other, solution)),
  };
}

/**
 * The kit to advise somewhere: the one the plan takes most there. Where the plan never comes (before
 * the item's own phase, or an EXP it can't reach) it has no say, and the best score counts.
 */
function mainOf(use: Amounts, scores: Scores): Material {
  if (MATERIALS.some((m) => use[m] > 0)) return MATERIALS.reduce((a, b) => (use[b] > use[a] ? b : a));
  return MATERIALS.filter((m) => scores[m] !== null).reduce((a, b) => (scores[b]! > scores[a]! + 1e-9 ? b : a));
}

/**
 * How often the plan takes each kit in every state, for one item from where it is. The plan can mix
 * policies, and there several kits are worth the same; how often it takes each is what makes the
 * stock last, so this picks the kit the page advises.
 */
function takenIn({ item, start, target }: Request, { mix }: Solution): Amounts[] {
  const rules = RULES[item], perLevel = steps(item), oracle = oracles[item], end = target * perLevel;
  const { normalTransition, successTransition } = transitions(rules);
  const to = (s: State | null) => (s ? oracle.index(s) : end);
  const use = Array.from({ length: end }, () => ({ ...NONE }));
  for (const { weight, policy } of mix) {
    const visits = new Float64Array(end + 1);
    visits[oracle.index(start)] = 1;
    for (let i = 0; i < end; i++) {
      const s = { level: Math.floor(i / perLevel), exp: (i % perLevel) * rules.exp_step };
      const kit = MATERIALS[policy.actions[i]], p = rules.materials[kit].success_rates[s.level];
      use[i][kit] += weight * visits[i];
      visits[to(successTransition(s, target))] += visits[i] * p;
      visits[to(normalTransition(s, kit, target))] += visits[i] * (1 - p);
    }
  }
  return use;
}

/** The plan's kit in a state; when it has run out, the best of the others. */
function planned(i: number, left: Amounts, scores: Scores[], use: Amounts[]): Material {
  const kit = mainOf(use[i], scores[i]), others = MATERIALS.filter((m) => left[m]);
  return left[kit] || !others.length ? kit : others.reduce((a, b) => (scores[i][b]! > scores[i][a]! ? b : a));
}

/**
 * The upgrades from here if none is a super success, up to the next phase or until `pick`'s kit has run
 * out. The game ends a run of upgrades there too: "Reaching the next phase or completing all reps will
 * end maintenance".
 */
function walk({ item, start, target, kits }: Request, pick: (state: number, left: Amounts) => Material): Step[] {
  if (start.level >= target) return [];
  const { normalTransition } = transitions(RULES[item]), left = usesOf(kits), out: Step[] = [];
  for (let at = start; at.level === start.level;) {
    const kit = pick(oracles[item].index(at), left);
    if (!left[kit]) break;
    left[kit]--;
    at = normalTransition(at, kit, target) ?? { level: target, exp: 0 };
    out.push({ kit, to: at });
  }
  return out;
}

/**
 * The upgrades from here to the next phase if none is a super success: by the plan (`only` null),
 * or with one kit. It stops when the kits run out. By the plan it solves; `Plan.run` has that one
 * already, from the worker.
 */
export function runOf(request: Request, only: Material | null): Step[] {
  if (only) return walk(request, () => only);
  if (request.start.level >= request.target || !hasUse(request.kits)) return [];
  const solution = solve(request), scores = scoresOf(request, solution), use = takenIn(request, solution);
  return walk(request, (i, left) => planned(i, left, scores, use));
}

export const RUNS = 4000;
const SEED = 45;

/** mulberry32: a small seeded generator, so the same input always shows the same chance. */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The chance that this stock takes one item from `start` to `target`, by playing it out RUNS times.
 * A run follows the plan (one of its policies, drawn by weight). Once a kit runs out it goes on with
 * the best plan for the kits left, at the same prices; it fails only when no kit has 10 left.
 * With 4,000 runs the standard error is at most 0.8 of a percentage point.
 */
function finishChance({ item, start, target, kits }: Request, solution: Solution): number {
  const rules = RULES[item], oracle = oracles[item], perLevel = steps(item);
  const first = oracle.index(start), end = target * perLevel;
  const { normalTransition, successTransition } = transitions(rules);
  // where each upgrade leads, once per state: the runs below only look it up
  const to = (s: State | null) => (s ? oracle.index(s) : end);
  const normal = MATERIALS.map(() => new Int32Array(end));
  const jump = new Int32Array(end);
  for (let i = first; i < end; i++) {
    const s = { level: Math.floor(i / perLevel), exp: (i % perLevel) * rules.exp_step };
    MATERIALS.forEach((m, k) => { normal[k][i] = to(normalTransition(s, m, target)); });
    jump[i] = to(successTransition(s, target));
  }
  const rates = MATERIALS.map((m) => rules.materials[m].success_rates);
  const uses = usesOf(kits), stock = MATERIALS.map((m) => uses[m]);
  // by the kits that are left (one bit each); 0 stays empty
  const rest: (Uint8Array | null)[] = Array<null>(8).fill(null);
  const without = (left: number[]) => {
    const has = left.reduce((bits, n, k) => bits | (n > 0 ? 1 << k : 0), 0);
    if (!has) return null;
    const allowed = [0, 1, 2].filter((k) => has & (1 << k));
    return rest[has] ??= oracle.build(target, first, allowed, solution.prices, allowed).actions;
  };
  const next = random(SEED);
  let done = 0;
  for (let run = 0; run < RUNS; run++) {
    const left = [...stock];
    let draw = next(), pick = 0;
    while (pick < solution.mix.length - 1 && (draw -= solution.mix[pick].weight) >= 0) pick++;
    let actions: Uint8Array | null = solution.mix[pick].policy.actions;
    let at = first;
    while (at < end) {
      if (!(left[actions[at]] > 0)) actions = without(left);
      if (!actions) break;
      const kit = actions[at];
      left[kit]--;
      at = next() < rates[kit][Math.floor(at / perLevel)] ? jump[at] : normal[kit][at];
    }
    if (at >= end) done++;
  }
  return done / RUNS;
}

export interface Cell extends Row {
  level: number;
  /** The cell covers EXP from `from` up to, not including, `to`. */
  from: number;
  to: number;
}

/** EXP one cell of the table covers: an SR item's level is three cells, an R item's (1,000 EXP) is two. */
export const CELL_EXP: Record<Item, number> = { SR: 1000, R: 500 };

/**
 * How good each kit is in every state (level and EXP), the best at 1.
 *
 * The solver's plan comes with a price for each kit: what one upgrade with it is worth to this stock.
 * V(s) is the least expected price of taking an item from state s to the target. One upgrade with a
 * kit brings V down, on average, and costs the kit's price:
 *
 *   score(kit, s) = (V(s) - expected V after the upgrade) / price(kit)
 *
 * The best kit gets back exactly its price, so it scores 1, and no kit scores more (that is what makes
 * V the least). 0.8 means 80% of the kit's worth is put to use here and the rest is wasted.
 * A kit with fewer than 10 left has no price, and no score.
 */
function scoresOf({ item, target, kits }: Request, { prices }: Solution): Scores[] {
  const rules = RULES[item], perLevel = steps(item), oracle = oracles[item];
  const { normalTransition, successTransition } = transitions(rules);
  const allowed = [0, 1, 2].filter((k) => kits[MATERIALS[k]] >= KITS_PER_USE);
  const { values } = oracle.build(target, 0, allowed, prices, allowed);
  const V = (s: State | null) => (s ? values[oracle.index(s)] : 0);
  return Array.from(values, (v, i) => {
    const s = { level: Math.floor(i / perLevel), exp: (i % perLevel) * rules.exp_step };
    const big = V(successTransition(s, target));
    return each((m, k) => {
      if (!allowed.includes(k)) return null;
      const p = rules.materials[m].success_rates[s.level];
      return (v - p * big - (1 - p) * V(normalTransition(s, m, target))) / prices[k];
    });
  });
}

/**
 * The table: a cell's score is the mean over its states, 100 EXP apart (10 for an SR item, 5 for an R
 * item), and its best kit the one the plan uses most there (`mainOf`). It reads the same prices as `plan`.
 */
function tableOf(item: Item, scores: Scores[], use: Amounts[]): Cell[] {
  const width = CELL_EXP[item], per = RULES[item].exp_per_level, perCell = width / RULES[item].exp_step;
  return meansOf(item, scores).map((mean, c) => {
    const uses = use.slice(c * perCell, (c + 1) * perCell), from = (c * width) % per;
    const main = mainOf(amounts((m) => uses.reduce((sum, u) => sum + u[m], 0)), mean);
    return { level: Math.floor((c * width) / per), from, to: from + width, ...rowOf(mean, main) };
  });
}

/** The mean score of each kit in every cell. */
function meansOf(item: Item, scores: Scores[]): Scores[] {
  const perCell = CELL_EXP[item] / RULES[item].exp_step;
  return Array.from({ length: scores.length / perCell }, (_, c) => {
    const states = scores.slice(c * perCell, (c + 1) * perCell);
    return each((m) => (states[0][m] === null ? null : states.reduce((sum, s) => sum + s[m]!, 0) / perCell));
  });
}

/** The scores before they are rounded to percentages, in every state and in every cell: for checking them. */
export function exactScores(request: Request): { states: Scores[]; cells: Scores[] } {
  const states = scoresOf(request, solve(request));
  return { states, cells: meansOf(request.item, states) };
}

/** The first `n` upgrades of a run, recorded: the kits they took, and where the item is now. Null when the run is shorter. */
export function recordRun({ item, start, target, kits }: Request, steps: Step[], n: number, result: "normal" | "super"):
  Pick<Request, "start" | "kits"> | null {
  if (!Number.isInteger(n) || n < 1 || n > steps.length) return null;
  const taken = steps.slice(0, n);
  // a run stays in one phase, so a super success leads to the same milestone from anywhere in it
  const next = transitions(RULES[item]).successTransition(start, target) ?? { level: target, exp: 0 };
  return {
    start: result === "super" ? next : taken[n - 1].to,
    kits: amounts((m) => kits[m] - KITS_PER_USE * taken.filter((s) => s.kit === m).length),
  };
}

export { MAX_LEVEL };
