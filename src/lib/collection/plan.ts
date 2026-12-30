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

/** Whole percentages that add up to 100: rounded down, then the largest remainders get the rest. */
export function percents(shares: Amounts): Amounts {
  const raw = MATERIALS.map((m) => shares[m] * 100);
  const whole = raw.map((x) => Math.floor(x + 1e-9));
  const order = [0, 1, 2].sort((a, b) => (raw[b] - whole[b]) - (raw[a] - whole[a]));
  for (let short = 100 - whole.reduce((a, b) => a + b, 0), i = 0; short > 0; short--, i++) whole[order[i]]++;
  return amounts((_, i) => whole[i]);
}

/** From this percentage up a kit that isn't the cell's main one is still usable. The only threshold for the marks. */
export const USABLE_FROM = 5;
export type Mark = "main" | "usable" | "avoid";
/** The marks of a cell, from its percentages: the highest is the main kit (so are ties with it). */
export const marks = (pct: Amounts): Record<Material, Mark> => {
  const top = Math.max(...MATERIALS.map((m) => pct[m]));
  const mark = (x: number): Mark => (x === top ? "main" : x >= USABLE_FROM ? "usable" : "avoid");
  return { R: mark(pct.R), SR: mark(pct.SR), SSR: mark(pct.SSR) };
};

const oracles = Object.fromEntries(ITEMS.map((i) => [i, createOracle(RULES[i])])) as
  Record<Item, ReturnType<typeof createOracle>>;
const steps = (item: Item) => RULES[item].exp_per_level / RULES[item].exp_step;

export const usesOf = (kits: Amounts): Amounts => amounts((m) => Math.floor(kits[m] / KITS_PER_USE));

/**
 * The best plan for a stock. First the item at hand; then what is left takes as many more items as
 * possible, on average, from level 0 to the same target. So the count is 1 (this item) + n.
 *
 * SHIKI1255's planner spends the whole stock on items that all start where this one is. From level 0
 * that is the same question, and the answers are equal. From level 14 it would spread every kit over
 * the last level only, and tell a player to use kits there that are worth more on the next item.
 *
 * When the stock doesn't cover this item on average, there is no next one, and the answer is
 * SHIKI1255's: all of it goes to this item, and the count is below 1. The two meet at exactly 1.
 *
 * One unit is "this item + n". The right n is where the stock covers exactly one unit; each round
 * takes the largest n the last plan can pay for.
 */
function solve({ item, start, target, kits }: Request): { solution: Solution; count: number } {
  const oracle = oracles[item];
  const request = { start, target, availableAttempts: usesOf(kits) };
  validateRequest(RULES[item], request);
  let solution = optimizeCapacity(oracle, request);
  if (!(solution.unit > 1) || oracle.index(start) === 0 || start.level >= target) return { solution, count: solution.unit };
  const has = request.availableAttempts;
  let n = 0;
  for (let round = 0; round < 40; round++) {
    const { startUsage, freshUsage } = solution;
    const pays = Math.max(0, Math.min(...MATERIALS.filter((m) => freshUsage[m] > 0)
      .map((m) => (has[m] - startUsage[m]) / freshUsage[m])));
    if (Math.abs(pays - n) <= 1e-9 * (1 + n)) break;
    n = pays;
    solution = optimizeCapacity(oracle, request, n, solution.mix.map((x) => x.policy));
  }
  return { solution, count: 1 + n };
}

/** Whether any kit is enough for one upgrade. */
export const hasUse = (kits: Amounts) => MATERIALS.some((m) => kits[m] >= KITS_PER_USE);

export interface Plan {
  state: "done" | "no-kits" | "ok";
  /** Items this stock finishes on average: this one, then others from level 0. Below 1, it is short for this one. */
  count: number;
  /** What to use now: each kit's share. One kit at 1, unless the best plan mixes several here. */
  now: Amounts;
  /** Kits this item takes on average, start to target. */
  kitsForThis: Amounts;
  /** Chance that this stock finishes one item, 0 to 1 (about: see `finishChance`). */
  chance: number;
}

const NONE: Amounts = { R: 0, SR: 0, SSR: 0 };

/** What to use now and what the stock is good for. */
export const plan = (request: Request): Plan => work(request).plan;
/** The table alone (see `tableOf`). */
export const table = (request: Request): Cell[] => work(request).table;

export interface Work { plan: Plan; table: Cell[] }

/** Everything the page shows for one input, from one solve. */
export function work(request: Request): Work {
  const { item, start, target, kits } = request;
  if (start.level < target && hasUse(kits)) {
    const { solution, count } = solve(request);
    return { plan: planOf(request, solution, count), table: tableOf(item, target, solution) };
  }
  // nothing to plan: the table is for items from level 0, with this stock or the default one
  const { solution } = solve({ item, target, start: { level: 0, exp: 0 }, kits: hasUse(kits) ? kits : DEFAULT_KITS });
  const done = start.level >= target;
  return {
    plan: { state: done ? "done" : "no-kits", count: 0, now: { ...NONE }, kitsForThis: { ...NONE }, chance: done ? 1 : 0 },
    table: tableOf(item, target, solution),
  };
}

function planOf(request: Request, solution: Solution, count: number): Plan {
  return {
    state: "ok", count, now: solution.probabilities,
    kitsForThis: amounts((m) => solution.startUsage[m] * KITS_PER_USE),
    chance: finishChance(request, solution),
  };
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

export interface Cell {
  level: number;
  /** The cell covers EXP from `from` up to, not including, `to`. */
  from: number;
  to: number;
  shares: Amounts;
}

/** EXP one cell of the table covers: an SR item's level is three cells, an R item's (1,000 EXP) is two. */
export const CELL_EXP: Record<Item, number> = { SR: 1000, R: 500 };

/**
 * The table: for each level and part of its EXP, how much of the upgrades there go to each kit.
 *
 * It reads the same solution as `plan`, so the cell the item is in agrees with what to use now. That plan
 * mixes a few policies (a policy names one kit for every level and EXP). For a policy, v(s) is the
 * chance that an item taken from level 0 passes through state s, and every pass is one upgrade. A cell
 * holds the states 100 EXP apart, 10 of them for an SR item and 5 for an R item:
 *
 *   share(kit) = sum of weight x v(s), over policies and the cell's states where the policy uses the kit,
 *                divided by the same sum over all its states
 *
 * So 60% means that 60% of the upgrades made in this cell, over the whole plan, use that kit, and a
 * state most items skip counts for little. In a cell no item reaches (a super success is certain
 * before it) every state counts the same instead.
 */
function tableOf(item: Item, target: Target, solution: Solution): Cell[] {
  const rules = RULES[item], perLevel = steps(item), perCell = CELL_EXP[item] / rules.exp_step;
  const { normalTransition, successTransition } = transitions(rules);
  const states = target * perLevel, cells = states / perCell;
  const passes = MATERIALS.map(() => new Float64Array(cells));
  const plain = MATERIALS.map(() => new Float64Array(cells));
  for (const { weight, policy: { actions } } of solution.mix) {
    const visit = new Float64Array(states);
    visit[0] = 1;
    for (let i = 0; i < states; i++) {
      const kit = actions[i], cell = Math.floor(i / perCell);
      plain[kit][cell] += weight;
      if (!visit[i]) continue;
      passes[kit][cell] += weight * visit[i];
      const s = { level: Math.floor(i / perLevel), exp: (i % perLevel) * rules.exp_step };
      const p = rules.materials[MATERIALS[kit]].success_rates[s.level];
      const a = normalTransition(s, MATERIALS[kit], target), b = successTransition(s, target);
      if (a) visit[a.level * perLevel + a.exp / rules.exp_step] += (1 - p) * visit[i];
      if (b) visit[b.level * perLevel + b.exp / rules.exp_step] += p * visit[i];
    }
  }
  return Array.from({ length: cells }, (_, c) => {
    const sum = passes.reduce((s, x) => s + x[c], 0);
    const from = sum > 0 ? passes : plain;
    const total = from.reduce((s, x) => s + x[c], 0);
    const exp = (c * CELL_EXP[item]) % rules.exp_per_level;
    return {
      level: Math.floor((c * CELL_EXP[item]) / rules.exp_per_level), from: exp, to: exp + CELL_EXP[item],
      shares: amounts((_, k) => from[k][c] / total),
    };
  });
}

/** R kits from nothing to an SR item at level 5: an R item to 15 and traded, or the SR item itself. */
export const R_FIRST = { traded: 170, direct: 203 } as const;

/** One recorded result: 10 kits gone, and where the item is now. */
export function record({ item, start, target, kits }: Request, kit: Material, result: "normal" | "super"):
  Pick<Request, "start" | "kits"> | null {
  if (start.level >= target || kits[kit] < KITS_PER_USE) return null;
  const { normalTransition, successTransition } = transitions(RULES[item]);
  const next = result === "super" ? successTransition(start, target) : normalTransition(start, kit, target);
  return { start: next ?? { level: target, exp: 0 }, kits: { ...kits, [kit]: kits[kit] - KITS_PER_USE } };
}

export { MAX_LEVEL };
