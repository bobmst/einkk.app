# Contracts

JSON Schemas (draft 2020-12) for everything that crosses the boundary between this site and the private
engine. This directory is the single source of truth for both sides.

| Schema | Written by | Read by | Version |
|---|---|---|---|
| `prediction.schema.json` | engine (outbox) | site | 0.11.0 (draft): optional nested `bands` (0.2.0), the `residuals` they come from (0.3.0), `shadow_nowcast`, the reference-only final line with today's player reports (0.4.0; 0.5.0 made it this server's final line instead of JP's day line), `code_sha`, the engine commit that made the forecast (0.6.0), `rank_slide`, where a rank read now is likely to end at the close, per start rank, for the checker (0.7.0), `band.method` `conformal_shifted` with `band.shifted_from`, a band moved from another route (0.8.0), and optional `state.line_progress`, how far the line had come when the forecast was issued, for the form's digit check; the day-line anchor source `official` is renamed `x_post`, since the daily lines come from a community post on X (0.9.0), and optional `rank_cells`, the predicted final score at in-game ranks such as #50, #100 and #200, a rank axis of its own with each cell's own range (0.10.0), and an optional `level` on a percentile cell, which then carries its own range (`lo`–`hi` at that level) instead of the line's band scaled to it (0.11.0) |
| `report.schema.json` | site (inbox) | engine | 0.2.0 (draft): optional `client.season_key`, one network's key for the whole season (0.2.0) |
| `final-report.schema.json` | site (inbox, `final_reports`) | engine | 0.1.0 (draft) |
| `check.schema.json` | site (inbox, `checks`) | engine | 0.1.0 (draft) |
| `season.schema.json` | engine (outbox) | site | 0.4.0 (draft): optional `previous`, the season before while its final results are still taken (0.2.0); `starts_at`/`ends_at` may be null while the season is upcoming and its dates aren't known (0.3.0); optional `finals_close_at`, an early end to final results (0.4.0) |
| `history.schema.json` | engine (outbox) | site | 0.4.0 (draft): the band is optional, `hit: null` without one (0.2.0); `final.estimate` and the `survey_and_reports` source (0.3.0); optional `path` per entry, the season graded on every forecast shown during the raid, and `path_from_season` (0.4.0) |
| `finals.schema.json` | engine (outbox, `finals/s<n>.json`) | site | 0.1.0 (draft) |
| `frame.schema.json` | engine (rehearsal outbox only, `frames/<id>/frame.json`) | site (uat, previews) | 0.1.0 (draft) |

`report.schema.json` describes one in-raid player report as the site stores it. It holds numbers
only, with exactly one of `rank_pc` / `rank_n`. The site sets `id`, `submitted_at` and `client`;
`client` carries salted hashes and never an IP address or account: `rate_key`, which changes every
UTC day and only limits how many reports one network sends in an hour, and `season_key` (0.2.0),
which stays the same all season and equals the `season_key` of a final result from the same network.
Reports stored before 0.2.0 have no `season_key`. A reader of stored reports accepts every earlier
minor version of the same major: the schema pins the version the site writes today.

`final-report.schema.json` is one player's final result for a closed season, kept apart from the
in-raid reports. It has no `read_at`, and its `client` carries two salted keys (address + season,
and a random browser id) so the engine can count distinct players.

`check.schema.json` (#100) is one damage a player looked up in the checker during a live raid: server,
season, damage and the time, plus the network's `season_key` (the same value its in-raid reports carry),
and no rank. It has no Turnstile check behind it, so it is a hint, never a report. The same network,
server and damage within 6 hours is stored once.

`season.schema.json` is the season the site shows: boss, UTC schedule, `state` (upcoming → live →
measuring → closed) and the Tally survey, which is `null` until the form exists. The site links
to the survey only after the raid has ended and while the survey window is open. The schema
accepts only `https://tally.so/` URLs, because the site renders this value as a link.
`previous` carries the season before (number, schedule, survey) for as long as its final-results
window may be open: the next season is usually announced inside it, and the site keeps taking and
offering the closing season's final results until that window ends.
The next boss is often known before its dates, so an `upcoming` season may be published with
`starts_at` and `ends_at` both `null` (0.3.0): the page shows the boss marked "Upcoming"
and no countdown, and the Worker takes no reports for it. The schema allows null dates only
together and only while `state` is `upcoming`.
`finals_close_at` (0.4.0), on the season or on `previous`, ends that season's final results at
the given minute, before the default window (END + 20 days 23:59 JST) or the survey's `closes_at`
would: the maintainer closes collection once enough results are in.

`history.schema.json` is our track record. Each season and server entry holds one or both of:
- **the forecast of record**, with its band and grading (`error_pct`, `hit`; `null` until graded).
  S15–S20 were posted without a range, so those entries have no band and grade with `hit: null`;
- **the final 3% line, when we measured it ourselves**. The `source` is `manual_collection` (the
  maintainer's own collection from community posts, S14–S34), `survey` (our end-of-season survey)
  `reports` (final results sent to this site after the raid) or `survey_and_reports`. `n` counts
  distinct players and is required for those sources. `estimate: true` marks a line read off the
  server's curve because no observation sat near 3%; forecasts are not graded against it.
- **from `path_from_season` on (0.4.0), the whole path**: `path` grades every forecast published
  for the server during the raid against the measured final line. `error_pct` is the mean miss,
  |100 x ln(forecast / final)|, each forecast weighted by the hours it stood and by when that
  server's players visit; `hit_share` is the share of that time the range held the line, read
  against the ranges' stated `level`; `last` is the last forecast before the close with its signed
  miss and hit. `null` until graded, absent on seasons before `path_from_season`, which keep the
  forecast of record alone. The engine computes the weights; neither they nor anything fitted is
  published, only the grades. The forecast of record and its `grading` stay on every entry.

`finals.schema.json` is what players' final results say about each server once a raid has closed
(`finals/s<n>.json`). Until `settles_at`, a fixed time after the close, it carries only counts:
how many players sent a result, and how many sit near 3%. No number, because any number on the page
could be sent back to us as a final result. After it, each server's 3% line for the season
(`confirmed` with three or more results inside 2.85–3.15%, or JP's official last-day line), and,
with five or more players inside 2.5–3.5%, the results themselves and the tier table on the curve
through them.

`frame.schema.json` (solo_raid_predict ADR 0007) names one moment of a season: the private
engine computes that moment's documents and puts them under `frames/<id>/` in the rehearsal
outbox (einkk-outbox-dev) next to `frame.json`. In rehearsal mode the page opened with
`?frame=<id>` reads those documents and freezes its display clock at `at` (`?at=` alone
freezes the clock on the live rehearsal documents), so UAT shows a state exactly as it
looked and stays in it. Production never reads a frame: its Worker reports
`mode: "production"` and the page ignores both parameters.

JP's final line is the last official-day value from community posts, copied by hand, so it is
`manual_collection` too. Nothing is taken from another site's compiled data. Legacy bands carry
`method: t_in_sample_legacy` and `level: null`, because they never certified the level they were
labelled with.

## Examples and checks

`examples/<schema name>/` holds `valid-*.json` and `invalid-*.json` documents; each invalid one
breaks exactly one rule. `npm test` (also run in CI) checks two things:
- every schema compiles as draft 2020-12 under Ajv's strict mode;
- every example passes (`valid-*`) or fails (`invalid-*`) under `@cfworker/json-schema`, the
  validator the Worker uses at runtime.

## Rules

- Every document carries `schema_version`, and every schema pins it with `const`.
- Versions follow semver:
  - **patch** for wording or description changes;
  - **minor** for new optional fields;
  - **major** for anything that removes or renames a field, makes a field required, or changes its meaning or units.
- A release of the contracts is tagged `contracts-vX.Y.Z`. The engine pins one tag and checks that its
  output validates against it in CI.
- Units are 0.1B (1e8 damage) unless a field says otherwise. Percentiles are raw percentages
  (`3.0` = the top 3%).
- A band always travels with the confidence level it actually certifies and with the method that built it. A band
  moved from another route's forecast says so (`conformal_shifted`) and names that route: it keeps the level it
  was built for, but has no walk-forward record of its own.
