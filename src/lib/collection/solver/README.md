# Solver, from SHIKI1255's planner

`types.ts`, `rules.ts`, `policy.ts`, `master.ts` and `optimizer.ts` come from `src/core/` of
[nikke-sr-collection-planner](https://github.com/SHIKI1255/nikke-sr-collection-planner), v1.4.0, commit
`151745b`, MIT license (`LICENSE` in this folder, which stays with these files).

Changes made here:

- `optimizer.ts` also returns the policies it mixed (`mix`) and the kits' prices (`prices`). The table and the
  chance to finish read them.
- Left out: the engine wrapper (cache, shortage estimate), the ruleset validator, and everything outside
  `src/core/`. Rules are constants here (`../rules.ts`), checked by `../collection.test.ts`.
