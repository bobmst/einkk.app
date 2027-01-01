// The collection upgrade planner's numbers, worked out in the player's browser: which kit to use
// now, how many items a stock can finish, the chance to finish this one, and the table.
//
// Each kit gets a price from the stock plus three months of income (`pricesOf`). The advice, the table,
// the average use and the chance all follow from these prices and the one rule in `Choice`.
// The solver is SHIKI1255's (./solver, MIT). No request leaves the page.
import { INCOME_MONTHS, MONTHLY_USES } from "./income";
import { ITEMS, KITS_PER_USE, MAX_LEVEL, RULES, type Item, type Target } from "./rules";
import { optimizeCapacity } from "./solver/optimizer";
import { createOracle } from "./solver/policy";
import { transitions, validateRequest } from "./solver/rules";
import { amounts, MATERIALS, type Amounts, type Material, type Oracle, type State } from "./solver/types";

export { MATERIALS };
export type { Amounts, Material, State };

export interface Request {
  item: Item;
  start: State;
  target: Target;
  /** Kits, not upgrades. */
  kits: Amounts;
}

/** How much of each kit's worth is put to use somewhere, at most 1 (see `Choice`). */
export type Scores = Record<Material, number>;

/** The lowest percentages of the marks a kit gets when it isn't the one to use; below the last one it isn't advised. The only place they are set. */
export const MARKS = { good: 90, usable: 75 } as const;
export type Mark = "best" | "good" | "usable" | "avoid";

/** The kits somewhere, as the page shows them; null for a kit the player has fewer than 10 of (the item's own row only). */
export interface Row {
  /** Whole percentages. */
  pct: Record<Material, number | null>;
  /** Read off the percentages, so the two views never disagree. */
  mark: Record<Material, Mark | null>;
  /** The kit to use: the only "best". */
  main: Material;
}

/**
 * The kit to use shows 100% and every other 99% at most, also where another is worth as much. When the
 * kits worth it have run out, `main` is the least waste of those left, and it shows its real percentage:
 * that can be lower than another's, as a share of a cheap kit is less than the same share of a dear one.
 */
export function rowOf(scores: Scores, main: Material, has: (m: Material) => boolean = () => true): Row {
  const full = scores[main] > 1 - TIE;
  const pct = perKit((m) => (!has(m) ? null : m === main && full ? 100 : Math.max(0, Math.min(99, Math.round(scores[m] * 100)))));
  const mark = (m: Material): Mark | null => {
    const x = pct[m];
    return x === null ? null : m === main ? "best" : x >= MARKS.good ? "good" : x >= MARKS.usable ? "usable" : "avoid";
  };
  return { pct, mark: perKit(mark), main };
}

const perKit = <T>(get: (m: Material) => T): Record<Material, T> => ({ R: get("R"), SR: get("SR"), SSR: get("SSR") });
/** Costs closer than this share of a kit's price are the same: the prices themselves aren't more exact. */
const TIE = 1e-7;

const oracles = Object.fromEntries(ITEMS.map((i) => [i, createOracle(RULES[i])])) as
  Record<Item, ReturnType<typeof createOracle>>;
const steps = (item: Item) => RULES[item].exp_per_level / RULES[item].exp_step;

export const usesOf = (kits: Amounts): Amounts => amounts((m) => Math.floor(kits[m] / KITS_PER_USE));

/**
 * The most items a stock can finish on average, each from where this one is to the target. It counts the
 * stock alone, no income. This is SHIKI1255's planner's goal and answer. It is a limit: the advice weighs
 * the kits for more than this one item, so following it finishes a little less.
 */
function capacity({ item, start, target, kits }: Request): number {
  const request = { start, target, availableAttempts: usesOf(kits) };
  validateRequest(RULES[item], request);
  return optimizeCapacity(oracles[item], request).unit;
}

/** The level an SR item starts at when a finished R item is turned into it. */
const SR_FROM = 5;

/**
 * The whole way an item goes, as one: an R item from 0 to 15, turned into an SR item at 5, which goes on to
 * 15. Every way through the R part ends in the same place, so its best plan doesn't depend on the SR part.
 */
const route: Oracle = {
  index: () => 0,
  build(_target, _start, allowed, costs, order) {
    const from = SR_FROM * steps("SR");
    const r = oracles.R.build(MAX_LEVEL, 0, allowed, costs, order), sr = oracles.SR.build(MAX_LEVEL, from, allowed, costs, order);
    return {
      values: Float64Array.of(r.values[0] + sr.values[from]),
      usage: r.usage.map((use, m) => Float64Array.of(use[0] + sr.usage[m][from])),
      actions: Uint8Array.from([...r.actions, ...sr.actions.subarray(from)]),
      tied: r.tied || sr.tied,
    };
  },
};

/**
 * What one upgrade with each kit is worth to this stock, the R kit at 1. The stock and the income of the
 * next months go to as many whole ways (`route`) as possible, on average, and these are the prices at
 * that optimum: how much a little more of each kit would add. So they depend on the stock alone, not on
 * the item, where it is or its target, and one stock has one table.
 */
export function pricesOf(kits: Amounts): number[] {
  const uses = usesOf(kits), availableAttempts = amounts((m) => uses[m] + INCOME_MONTHS * MONTHLY_USES[m]);
  const { prices } = optimizeCapacity(route, { start: { level: 0, exp: 0 }, target: MAX_LEVEL, availableAttempts });
  return prices.map((p) => p / prices[0]);
}

/** Whether any kit is enough for one upgrade. */
export const hasUse = (kits: Amounts) => MATERIALS.some((m) => kits[m] >= KITS_PER_USE);

export interface Plan {
  state: "done" | "no-kits" | "ok";
  /** The most items this stock can finish on average, each from where this one is (`capacity`). Below 1, it is short for this one. */
  count: number;
  /** What to use now; null when there is nothing to plan. */
  kit: Material | null;
  /** The kits at the item's exact EXP, `main` being `kit`; null when there is nothing to plan. */
  now: Row | null;
  /** The upgrades to do now, all with `kit`: `runOf(request, null)`, already worked out. */
  run: Step[];
  /** Kits this item takes on average, start to target, by the plan (`playOut`). */
  kitsForThis: Amounts;
  /** Chance that this stock finishes one item, 0 to 1 (about, unless `certain`: see `playOut`). */
  chance: number;
  /** The chance is exactly 0 or 1: no luck can finish the item, or none can stop it. */
  certain: boolean;
}

/** One upgrade that isn't a super success: the kit it takes, and where the item is after it. `certain`: it always is one, and leads to the milestone. */
export interface Step { kit: Material; to: State; certain?: true }

/** The kits a run takes, all of one kind. */
export const kitsNow = (run: Step[]): number => run.length * KITS_PER_USE;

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

/** Everything the page shows for one input. */
export function work(request: Request): Work {
  const { item, start, target, kits } = request;
  const choice = new Choice(item, target, pricesOf(kits)), cells = tableOf(choice);
  if (start.level >= target || !hasUse(kits)) {
    const done = start.level >= target;
    return {
      plan: { state: done ? "done" : "no-kits", count: 0, kit: null, now: null, run: [], kitsForThis: { ...NONE }, chance: done ? 1 : 0, certain: true },
      table: cells,
    };
  }
  const at = oracles[item].index(start), has = (m: Material) => kits[m] >= KITS_PER_USE;
  const kit = choice.best(at, has)!, now = rowOf(choice.scores(at), kit, has);
  const own = (c: Cell) => c.level === start.level && start.exp >= c.from && start.exp < c.to;
  return {
    plan: { state: "ok", count: capacity(request), kit, now, run: walk(request, planned(choice)), ...playOut(request, choice) },
    table: cells.map((c) => (own(c) ? { ...c, ...now } : c)),
  };
}

/**
 * Which kit to use, everywhere on the page. V(s) is the least expected price of taking an item from
 * state s to the target. An upgrade with a kit costs its price plus the expected V after it, and the kit
 * to use is the one with the least cost among those the player has; between equal ones the lower rarity.
 * When the best kit has run out the next one is used: nobody is told to wait.
 *
 * A kit's score is what an upgrade saves of V, over its price: 1 for a kit worth it, 0.8 when a fifth
 * of its worth is wasted. Which kit to use goes by the waste itself, not by this share.
 */
class Choice {
  readonly item: Item;
  /** One number a state: `end` is the target. */
  readonly end: number;
  /** Per kit and state: the expected price of an upgrade and all that follow, above V. Never below 0. */
  private readonly waste: Float64Array[];
  /** Kits the plan takes from each state when it has enough of all, in upgrades. */
  readonly usage: Float64Array[];
  /** Where each upgrade leads, and how likely a super success is. */
  readonly normal: Int32Array[];
  readonly jump: Int32Array;
  readonly rate: Float64Array[];
  private readonly prices: number[];

  constructor(item: Item, target: Target, prices: number[]) {
    const rules = RULES[item], perLevel = steps(item), end = target * perLevel, oracle = oracles[item];
    const { normalTransition, successTransition } = transitions(rules);
    const all = MATERIALS.map((_, k) => k), { values } = oracle.build(target, 0, all, prices, all);
    const to = (s: State | null) => (s ? oracle.index(s) : end), V = (i: number) => (i < end ? values[i] : 0);
    const arrays = () => MATERIALS.map(() => new Float64Array(end));
    this.item = item;
    this.end = end;
    this.prices = prices;
    this.waste = arrays();
    this.usage = arrays();
    this.rate = arrays();
    this.normal = MATERIALS.map(() => new Int32Array(end));
    this.jump = new Int32Array(end);
    for (let i = end - 1; i >= 0; i--) {
      const s = { level: Math.floor(i / perLevel), exp: (i % perLevel) * rules.exp_step };
      this.jump[i] = to(successTransition(s, target));
      MATERIALS.forEach((m, k) => {
        const p = this.rate[k][i] = rules.materials[m].success_rates[s.level];
        this.normal[k][i] = to(normalTransition(s, m, target));
        this.waste[k][i] = prices[k] + p * V(this.jump[i]) + (1 - p) * V(this.normal[k][i]) - values[i];
      });
      const best = MATERIALS.indexOf(this.best(i)!), p = this.rate[best][i];
      const after = (u: Float64Array, n: number) => (n < end ? u[n] : 0);
      this.usage.forEach((u, k) => {
        u[i] = Number(k === best) + p * after(u, this.jump[i]) + (1 - p) * after(u, this.normal[best][i]);
      });
    }
  }

  /** The kit to use in a state among those `has` allows; null without any. */
  best(i: number, has: (m: Material, k: number) => boolean = () => true): Material | null {
    let best = -1;
    MATERIALS.forEach((m, k) => {
      if (has(m, k) && (best < 0 || this.waste[k][i] < this.waste[best][i] - TIE * this.prices[0])) best = k;
    });
    return best < 0 ? null : MATERIALS[best];
  }

  scores(i: number): Scores {
    return amounts((_, k) => 1 - this.waste[k][i] / this.prices[k]);
  }
}

/** The plan's pick on a walk: the kit to use there, among those left. */
const planned = (choice: Choice) => (i: number, left: Amounts) => choice.best(i, (m) => left[m] > 0);

/**
 * The upgrades from here if none is a super success, all with the first kit `pick` takes, as the game's
 * repeats are: up to where `pick` changes kits, the next phase, or the last of that kit. Where that kit
 * always has a super success, the first upgrade ends the run at the milestone. The game ends a
 * run at a phase too: "Reaching the next phase or completing all reps will end maintenance".
 */
function walk({ item, start, target, kits }: Request, pick: (state: number, left: Amounts) => Material | null): Step[] {
  if (start.level >= target) return [];
  const { normalTransition, successTransition } = transitions(RULES[item]), left = usesOf(kits), out: Step[] = [];
  for (let at = start; at.level === start.level;) {
    const kit = pick(oracles[item].index(at), left);
    if (!kit || !left[kit] || (out.length && kit !== out[0].kit)) break;
    if (RULES[item].materials[kit].success_rates[at.level] >= 1) {
      out.push({ kit, to: successTransition(at, target) ?? { level: target, exp: 0 }, certain: true });
      break;
    }
    left[kit]--;
    at = normalTransition(at, kit, target) ?? { level: target, exp: 0 };
    out.push({ kit, to: at });
  }
  return out;
}

/**
 * One run of upgrades from here (`walk`): with the kit to use now for as long as it is the one (`only`
 * null), or with the kit the player chose. `Plan.run` has the first already, from the worker.
 */
export function runOf(request: Request, only: Material | null): Step[] {
  if (only) return walk(request, () => only);
  if (request.start.level >= request.target || !hasUse(request.kits)) return [];
  return walk(request, planned(new Choice(request.item, request.target, pricesOf(request.kits))));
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
 * One item played out by the plan RUNS times, at today's prices: the chance that the stock finishes it, and the
 * kits it takes on average. A kit that has run out is replaced by the next best one left. A run fails only
 * when no kit has 10 left; the average then counts what the rest of the way would take by the plan, so it says
 * what the item needs, also when the stock is short. The average is the exact one for a stock that never runs
 * out, corrected by the runs that did. With 4,000 runs the chance's standard error is at most 0.8 of a
 * percentage point. All or none of the runs finishing proves nothing by itself: `certain` is worked out apart.
 */
function playOut({ item, start, kits }: Request, choice: Choice): Pick<Plan, "chance" | "certain" | "kitsForThis"> {
  const { end, usage, normal, jump, rate } = choice, first = oracles[item].index(start);
  const uses = usesOf(kits), stock = MATERIALS.map((m) => uses[m]);
  // the kit to use in every state, by the kits that are left (one bit each)
  const picks: (Uint8Array | null)[] = Array<null>(8).fill(null);
  const pickWith = (left: number[]) => {
    const bits = left.reduce((b, n, k) => b | (n > 0 ? 1 << k : 0), 0);
    return bits ? picks[bits] ??= Uint8Array.from({ length: end }, (_, i) =>
      MATERIALS.indexOf(choice.best(i, (_m, k) => (bits & (1 << k)) > 0)!)) : null;
  };
  const next = random(SEED), extra = [0, 0, 0];
  let done = 0;
  for (let run = 0; run < RUNS; run++) {
    const left = [...stock];
    let pick = pickWith(left), at = first, short = MATERIALS.some((_, k) => !left[k]);
    if (short) usage.forEach((u, k) => { extra[k] -= u[at]; });
    while (at < end && pick) {
      const kit = pick[at];
      if (short) extra[kit]++;
      at = next() < rate[kit][at] ? jump[at] : normal[kit][at];
      if (--left[kit] > 0) continue;
      pick = pickWith(left);
      if (short || at >= end) continue;
      short = true;                                        // from here on the run may leave the plan's own way
      usage.forEach((u, k) => { extra[k] -= u[at]; });
    }
    if (at >= end) done++;
    else usage.forEach((u, k) => { extra[k] += u[at]; });
  }
  // the correction is from a sample: no kit below 0, nor above the stock when every run got by with it
  const most = (k: number) => (done === RUNS ? stock[k] : Infinity);
  const certain = done === 0 ? cannotFinish(first, stock, choice) : done === RUNS && cannotFail(first, stock, choice, pickWith);
  return { chance: done / RUNS, certain, kitsForThis: amounts((_, k) => Math.min(most(k), Math.max(0, usage[k][first] + extra[k] / RUNS)) * KITS_PER_USE) };
}

/**
 * Whether the stock is too small even if every upgrade is a super success. Any kit can have one in any phase,
 * and it leads to the next milestone, which no normal result goes past: so no way takes fewer upgrades.
 */
function cannotFinish(first: number, stock: number[], { end, jump }: Choice): boolean {
  let needed = 0;
  for (let at = first; at < end; at = jump[at]) needed++;
  return stock.reduce((a, b) => a + b, 0) < needed;
}

/**
 * Whether the item is finished whatever the results, using the kit `pickWith` says each time. It tries every
 * order of results, as "all normal" isn't always the worst one: a super success can lead to where the plan
 * uses a scarcer kit. Between two milestones the normal results are one line of upgrades, and each super
 * success leaves it for the next milestone, so only the kits left at the milestones have to be kept apart:
 * a few thousand cases at most.
 */
function cannotFail(first: number, stock: number[], { end, normal, jump, rate }: Choice, pickWith: (left: number[]) => Uint8Array | null): boolean {
  const seen = new Set<number>(), open: [number, number[]][] = [[first, [...stock]]];
  const reach = (at: number, left: number[]) => {
    // no way takes as many as 256 upgrades with one kit: 15 phases of 15 at most
    const key = left.reduce((k, n, m) => k * 256 + stock[m] - n, at);
    if (at < end && !seen.has(key)) { seen.add(key); open.push([at, [...left]]); }
  };
  for (let next = open.pop(); next; next = open.pop()) {
    const [from, left] = next, milestone = jump[from];
    for (let at = from; ;) {
      const pick = pickWith(left);
      if (!pick) return false;
      const kit = pick[at];
      left[kit]--;
      reach(milestone, left);
      if (rate[kit][at] >= 1) break;
      at = normal[kit][at];
      if (at >= milestone) break;                          // the same place with the same kits left
    }
  }
  return true;
}

export interface Cell extends Row {
  level: number;
  /** The cell covers EXP from `from` up to, not including, `to`. */
  from: number;
  to: number;
}

/** EXP one cell of the table covers: an SR item's level is three cells, an R item's (1,000 EXP) is two. */
export const CELL_EXP: Record<Item, number> = { SR: 1000, R: 500 };

/** The table: every cell has the scores and the kit to use at the EXP it starts from, with enough of every kit. */
function tableOf(choice: Choice): Cell[] {
  const { item } = choice, width = CELL_EXP[item], per = RULES[item].exp_per_level, states = width / RULES[item].exp_step;
  return Array.from({ length: choice.end / states }, (_, c) => {
    const from = (c * width) % per, i = c * states;
    return { level: Math.floor((c * width) / per), from, to: from + width, ...rowOf(choice.scores(i), choice.best(i)!) };
  });
}

/** The scores before they are rounded to percentages, in every state: for checking them. */
export function exactScores({ item, target, kits }: Request): Scores[] {
  const choice = new Choice(item, target, pricesOf(kits));
  return Array.from({ length: choice.end }, (_, i) => choice.scores(i));
}

/** The first `n` upgrades of a run, recorded: the kits they took, and where the item is now. Null when the run is shorter, or the last can't be normal. */
export function recordRun({ item, start, target, kits }: Request, steps: Step[], n: number, result: "normal" | "super"):
  Pick<Request, "start" | "kits"> | null {
  if (!Number.isInteger(n) || n < 1 || n > steps.length) return null;
  if (result === "normal" && steps[n - 1].certain) return null;
  const { kit } = steps[0];                                // a run is with one kit
  // a run stays in one phase, so a super success leads to the same milestone from anywhere in it
  const next = transitions(RULES[item]).successTransition(start, target) ?? { level: target, exp: 0 };
  return {
    start: result === "super" ? next : steps[n - 1].to,
    kits: { ...kits, [kit]: kits[kit] - KITS_PER_USE * n },
  };
}

export { MAX_LEVEL };
