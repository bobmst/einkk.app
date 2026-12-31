// The upgrade rules of the two collection items, as numbers. One upgrade uses 10 kits of one
// rarity. A normal result adds the kit's EXP; a super success jumps to the next milestone
// (level 5, 10 or 15). Reaching any phase drops the EXP left over. SHIKI1255's planner and the game's
// help text say so for 5, 10 and 15 only; the site owner saw it at every phase in the game on
// 2026-12-31 (./solver/rules.ts).
//
// When the game changes a rate, change it here and update `checked`; nothing else holds these numbers.
import type { Ruleset } from "./solver/types";

/** Kits one upgrade uses. */
export const KITS_PER_USE = 10;
export const MAX_LEVEL = 15;
export const TARGETS = [5, 10, 15] as const;
export type Target = (typeof TARGETS)[number];

export const ITEMS = ["R", "SR"] as const;
export type Item = (typeof ITEMS)[number];

const base = { action_size: KITS_PER_USE, exp_step: 100, milestones: [...TARGETS] };

export interface Rules extends Ruleset {
  /** Where the rates come from, and when they were last compared with it. */
  source: string;
  checked: string;
}

export const RULES: Record<Item, Rules> = {
  SR: {
    ...base,
    exp_per_level: 3000,
    // All 45 rates are the same in both sources. On 2026-12-30 the site owner compared them, the jump
    // to 5 / 10 / 15 and the loss of leftover EXP there with the game itself: no difference.
    source: "SHIKI1255/nikke-sr-collection-planner data/rulesets/2026-07-29.json; GameWith (updated 2026-12-27); the game's own screen",
    checked: "2026-12-30",
    materials: {
      R: { exp_per_action: 200, success_rates: [
        0.036, 0.059, 0.078, 0.113, 0.15, 0.022, 0.033, 0.049, 0.076, 0.125, 0.012, 0.022, 0.031, 0.047, 0.1] },
      SR: { exp_per_action: 500, success_rates: [
        0.11, 0.198, 0.287, 0.413, 0.55, 0.08, 0.12, 0.18, 0.28, 0.5, 0.054, 0.099, 0.144, 0.216, 0.45] },
      SSR: { exp_per_action: 1000, success_rates: [
        0.25, 0.4, 0.55, 0.75, 1, 0.2, 0.3, 0.45, 0.7, 1, 0.15, 0.275, 0.4, 0.6, 1] },
    },
  },
  R: {
    ...base,
    exp_per_level: 1000,
    // The site owner recorded these from the game on 2026-12-30: no difference in the EXP, the SSR kit's
    // 100% at every phase, and the R and SR kits' rates at phases 0-3, 5-7 and 10-12. A super success
    // skipped phases 4, 8, 9, 13 and 14, so the R and SR kits' 10 rates there are from GameWith only.
    source: "GameWith (updated 2026-12-27); the game's own screen, except the 10 rates above",
    checked: "2026-12-30",
    materials: {
      R: { exp_per_action: 200, success_rates: [
        0.176, 0.208, 0.24, 0.272, 0.4, 0.16, 0.192, 0.224, 0.272, 0.4, 0.144, 0.176, 0.224, 0.272, 0.4] },
      SR: { exp_per_action: 500, success_rates: [
        0.55, 0.65, 0.75, 0.85, 1, 0.5, 0.6, 0.7, 0.85, 1, 0.45, 0.55, 0.7, 0.85, 1] },
      SSR: { exp_per_action: 1000, success_rates: Array<number>(15).fill(1) },
    },
  },
};
