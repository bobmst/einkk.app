// From SHIKI1255/nikke-sr-collection-planner v1.4.0 (151745b), src/core/optimizer.ts, MIT: see LICENSE and README.md.
import { amounts, MATERIALS, zeroAmounts } from "./types";
import type { Optimizer, Policy, PolicyRecord, Solution } from "./types";
import { bestPolicyMix, dotActive, dualMaster } from "./master";

export function emptySolution(complete: boolean): Solution {
  return { raw: { feasible: true, converged: true, iterations: 0, relativeGap: 0 },
    unit: complete ? Infinity : 0, usage: zeroAmounts(), perUnit: zeroAmounts(),
    probabilities: zeroAmounts(), mix: [], startUsage: zeroAmounts(), freshUsage: zeroAmounts(), prices: [0, 0, 0] };
}

/**
 * Dual column generation for the existing expected-inventory model, three materials only.
 * Added here: `fresh`. One unit is then the item at `start` plus `fresh` items from level 0.
 * And `known`: policies of a nearby solution to begin with, so that few new ones are needed.
 */
export const optimizeCapacity: Optimizer = (oracle, { start, target, availableAttempts }, fresh = 0, known = []) => {
  if (start.level >= target) return emptySolution(true);
  const active = MATERIALS.map((m, i) => availableAttempts[m] > 0 ? i : -1).filter((i) => i >= 0);
  if (!active.length) return emptySolution(false);
  // Keep the optimization scale independent of inventory magnitude.
  const scale = Math.max(...Object.values(availableAttempts));
  const available = MATERIALS.map((m) => availableAttempts[m] / scale);
  if (active.some((i) => !(available[i] > 0) || !Number.isFinite(1 / available[i]))) {
    throw new Error("Attempt budget ratio exceeds numeric precision");
  }
  const policies: PolicyRecord[] = [];
  const signatures = new Set<string>();
  const index = oracle.index(start);
  const add = (policy: Policy) => {
    const expected = MATERIALS.map((_, m) => policy.usage[m][index] + fresh * policy.usage[m][0]);
    const ratios = expected.map((value, m) => active.includes(m) ? value / available[m] : 0);
    const signature = policy.actions.subarray(fresh > 0 ? 0 : index).join("");
    if (!signatures.has(signature)) {
      signatures.add(signature);
      policies.push({ ...policy, expected, ratios });
    }
    return ratios;
  };
  const query = (lambda: number[]) => {
    const costs = [0, 0, 0];
    for (const i of active) costs[i] = lambda[i] / available[i];
    let minimum = Infinity;
    for (let offset = 0; offset < active.length; offset++) {
      const order = [...active.slice(offset), ...active.slice(0, offset)];
      const policy = oracle.build(target, 0, active, costs, order);
      minimum = Math.min(minimum, dotActive(lambda, add(policy), active));
      // Different tie orders cannot change a policy with no tied choices.
      if (!policy.tied) break;
    }
    return minimum;
  };
  known.forEach(add);
  for (const i of known.length ? [] : active) {
    const lambda = [0, 0, 0];
    lambda[i] = 1;
    query(lambda);
  }
  const uniform = [0, 0, 0];
  for (const i of active) uniform[i] = 1 / active.length;
  if (!known.length) query(uniform);
  let lowerBound = 0;
  let iterations = 0;
  let converged = false;
  for (; iterations < 100; iterations++) {
    const master = dualMaster(policies, active);
    lowerBound = Math.max(lowerBound, query(master.lambda));
    if (master.value - lowerBound <= 1e-10 + 1e-10 * Math.abs(master.value)) {
      converged = true;
      iterations++;
      break;
    }
  }
  const master = dualMaster(policies, active);
  for (const i of active) {
    const perturbed = [...master.lambda];
    const epsilon = 1e-6;
    const donor = active.find((candidate) => candidate !== i && perturbed[candidate] > epsilon);
    if (donor !== undefined) {
      perturbed[i] += epsilon;
      perturbed[donor] -= epsilon;
      lowerBound = Math.max(lowerBound, query(perturbed));
    }
  }
  const mix = bestPolicyMix(policies, active);
  if (!mix || !(mix.value > 0) || !Number.isFinite(mix.value)) throw new Error("No feasible strategy");
  const unit = scale / mix.value;
  const perUnit = amounts((_, m) => mix.indices.reduce((sum, p, j) => sum + mix.weights[j] * policies[p].expected[m], 0));
  const usageAt = (state: number) =>
    amounts((_, m) => mix.indices.reduce((sum, p, j) => sum + mix.weights[j] * policies[p].usage[m][state], 0));
  const usage = amounts((m) => perUnit[m] * unit);
  const probabilities = zeroAmounts();
  mix.indices.forEach((p, j) => { probabilities[MATERIALS[policies[p].actions[index]]] += mix.weights[j]; });
  const relativeGap = Math.max(0, (mix.value - lowerBound) / mix.value);
  const feasible = MATERIALS.every((m) => Number.isFinite(usage[m]) && usage[m] >= 0 &&
    usage[m] <= availableAttempts[m] + 1e-10 + availableAttempts[m] * 1e-9) &&
    Math.abs(Object.values(probabilities).reduce((a, b) => a + b, 0) - 1) < 1e-9;
  if (!feasible || !Number.isFinite(unit)) throw new Error("Invalid numerical solution");
  return {
    raw: { feasible, converged: converged && relativeGap <= 1e-8, iterations,
      dualValue: master.value / scale, policies: policies.length, relativeGap },
    unit, usage, perUnit, probabilities,
    mix: mix.indices.map((p, j) => ({ weight: mix.weights[j], policy: policies[p] })),
    startUsage: usageAt(index), freshUsage: usageAt(0),
    prices: MATERIALS.map((_, m) => active.includes(m) ? master.lambda[m] / available[m] : 0),
  };
};
