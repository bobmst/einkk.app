# Solver, from SHIKI1255's planner

`types.ts`, `rules.ts`, `policy.ts`, `master.ts` and `optimizer.ts` come from `src/core/` of
[nikke-sr-collection-planner](https://github.com/SHIKI1255/nikke-sr-collection-planner), v1.4.0, commit
`151745b`, MIT license (`LICENSE` in this folder, which stays with these files).

Changes made here:

- `optimizer.ts` takes `fresh`: one unit can be the item at hand plus that many items from level 0. With 0, the
  default, it answers exactly what it answered before. `../plan.ts` says why. `known` starts it from the policies
  of a nearby solution; the test for the optimum is the same.
- `optimizer.ts` also returns the policies it mixed (`mix`), the kits' prices (`prices`) and the usage of the
  item at hand and of one from level 0 (`startUsage`, `freshUsage`). The table and the chance to finish read them. It always works out every level,
  not only those from `start` up.
- Left out: the engine wrapper (cache, shortage estimate), the ruleset validator, and everything outside
  `src/core/`. Rules are constants here (`../rules.ts`), checked by `../collection.test.ts`.
