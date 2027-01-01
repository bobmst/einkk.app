# Solver, from SHIKI1255's planner

`types.ts`, `rules.ts`, `policy.ts`, `master.ts` and `optimizer.ts` come from `src/core/` of
[nikke-sr-collection-planner](https://github.com/SHIKI1255/nikke-sr-collection-planner), v1.4.0, commit
`151745b`, MIT license (`LICENSE` in this folder, which stays with these files).

Changes made here:

- `rules.ts`: the EXP left over is dropped at every phase. Upstream drops it only at 5, 10 and 15, and the game's
  own help text names only those too, but the site owner saw it dropped at every phase in the game (2026-12-31).
  So the counts differ from upstream's when an item starts partway or a kit overshoots a phase.
- `optimizer.ts` also returns the kits' prices (`prices`). `../plan.ts` weighs the kits with them, over the whole way
  of an item (an R item from 0 to 15, then an SR item from 5 to 15).
- Left out: the engine wrapper (cache, shortage estimate), the ruleset validator, and everything outside
  `src/core/`. Rules are constants here (`../rules.ts`), checked by `../collection.test.ts`.
