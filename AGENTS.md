<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# einkk.app — project rules

- **This repository is public.** Never commit secrets (`.env*`, keys, tokens), raw player submissions or
  screenshots, or anything from the private engine repository: model code, coefficients, research notes or
  its database.
- The site reads predictions only from the outbox and writes player reports only to the inbox. It never calls
  the engine. See `docs/ARCHITECTURE.md`.
- Player reports are numbers only. Never add image upload or image storage. There is no admin area on this
  site: review tooling belongs to the private engine.
- Show only our own data (forecasts, bands, grading). Never republish data compiled by third parties.
- `contracts/` is the boundary with the engine. Change it only through a pull request, bump `schema_version`
  by semver (`contracts/README.md`), and keep every example valid.
- Player-facing text is in the season survey's five languages (English, 日本語, 한국어, 简体中文,
  繁體中文) plus Español, in `src/lib/i18n.ts`; the collection page's own text is in
  `src/lib/collection/text.ts`, so the home page doesn't carry it. Damage is in 0.1B (1e8) units unless a field says
  otherwise; the page shows it as 亿/億/억, or as billions to three decimals in English and Spanish.
- **New pull requests get a review.** Right after opening a PR, run the `pr-review` skill on it with
  `--comment` (`.claude/skills/pr-review/SKILL.md`), except for a trivially correct change (a typo, a
  version bump) or a bot-made PR: the maintainer looks at those, so spend no tokens on them. It sizes the
  review to the change: no subagent for a change with no logic (docs, comments, config, tests only), which
  the main session reviews itself; one reviewer for a contained logic change; two for a risky one (secrets,
  the data path or contracts, several modules: a compliance and a logic reviewer). New commits on a
  reviewed PR get one reviewer on the new diff only (#148). It validates each finding and posts only
  confirmed issues on the PR. Report what it posted. Fix the findings only when asked.
- **Every new season needs its boss art.** Once enikk.app shows the boss, run `npm run boss-image -- <season>`,
  commit `public/bosses/s<season>.webp` and release it before the raid opens. Without the file the season card
  shows no image, and nothing reports it.
- **Issues here are for player feedback only.** Never open an internal ticket in this repository: create it with
  `gh issue create -R bobmst/solo_raid_predict` (private). A PR names it in full, `Closes bobmst/solo_raid_predict#n`
  or `Part of bobmst/solo_raid_predict#n`, by number only: never its title or content.
- Issues use the templates in `.github/ISSUE_TEMPLATE/`. The triage labels are `needs-triage`, `needs-info`,
  `ready-for-agent`, `ready-for-human` and `wontfix`.
