// From SHIKI1255/nikke-sr-collection-planner v1.4.0 (151745b), src/core/rules.ts, MIT: see LICENSE and README.md.
import { MATERIALS } from "./types";
import type { Material, Ruleset, SolveRequest, State } from "./types";

export function validateRequest(rules: Ruleset, request: SolveRequest): void {
  const { start, target, availableAttempts } = request;
  if (!start || !Number.isSafeInteger(start.level) || start.level < 0 || start.level > rules.milestones.at(-1)! ||
      !Number.isSafeInteger(start.exp) || start.exp < 0 || start.exp >= rules.exp_per_level || start.exp % rules.exp_step !== 0 ||
      (start.level === rules.milestones.at(-1) && start.exp !== 0) || !rules.milestones.includes(target) ||
      !availableAttempts || MATERIALS.some((m) => !Number.isFinite(availableAttempts[m]) || availableAttempts[m] < 0)) {
    throw new Error("Invalid state, target, or attempt budget");
  }
}

export function transitions(rules: Ruleset) {
  function normalTransition(state: State, material: Material, target: number): State | null {
    if (!MATERIALS.includes(material)) throw new Error("Unsupported material");
    if (state.level >= target) return null;
    let level = state.level;
    let exp = state.exp + rules.materials[material].exp_per_action;
    if (exp >= rules.exp_per_level) {
      level++;
      exp = 0;                       // changed here: upstream drops the EXP left over at a milestone only
    }
    return level >= target ? null : { level, exp };
  }
  function successTransition(state: State, target: number): State | null {
    const level = rules.milestones.find((node) => node > state.level);
    return level === undefined || level >= target ? null : { level, exp: 0 };
  }
  return { normalTransition, successTransition };
}
