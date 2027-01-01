# Architecture

einkk.app is split across two repositories that never share code.

| | **einkk.app** (this repo, public) | **engine** (private) |
|---|---|---|
| Language | TypeScript / Next.js | Python |
| Owns | the website, player tools, the public read API, intake of player reports (validation and anti-abuse), and `contracts/` | data collection, data quality, forecasting models, scheduled runs, publishing predictions, and grading past seasons |
| Never contains | secrets, raw player submissions or screenshots, model code or coefficients | — |

## The boundary

```
engine ── writes ──> outbox: one versioned prediction document per server and update
                     (contracts/prediction.schema.json) ── read by ──> site
site ── writes ──> inbox: validated, rate-limited player reports ── read by ──> engine
```

- The site never calls the engine, and the engine never serves traffic. The two meet only at the inbox and
  the outbox.
- `contracts/` is the single source of truth for both sides. Changes go through a pull request here and
  follow semantic versioning: a breaking change is a major bump. The engine pins a tagged contract version
  and checks compatibility in its own CI.
- A prediction always carries the band's real confidence level and method, so a band can never be shown at
  a level it was not built for.

## Decided (2026-10-07)

- **No admin on the site.** Data-quality review, the quarantine queue and publish approval are internal
  tools of the private engine. The site has no admin routes.
- **In-raid reports are numbers only.** Players enter their server, their rank (a percentage or a number)
  and their damage. The site never accepts or stores images.
  - The form shows the value back formatted (for example "223.16 亿") so the player can confirm it.
  - It warns softly about implausible values.
  - The engine runs the statistical checks.
- **Two kinds of player data.**
  - In-raid reports come through this site.
  - The end-of-season survey stays on Tally. After the raid ends, the site links to it, using the survey
    link and window published in the season document.
- **Only our own data is shown.** That means our forecasts, bands and grading. We don't republish data that
  third parties compiled.

## Contracts

| Contract | Direction | Status |
|---|---|---|
| `prediction.schema.json` | engine → site | 0.8.0 (draft) |
| `season.schema.json` | engine → site | 0.4.0 (draft) |
| `history.schema.json` | engine → site | 0.3.0 (draft) |
| `report.schema.json` | site → engine | 0.2.0 (draft) |
| `final-report.schema.json` | site → engine | 0.1.0 (draft) |
| `check.schema.json` | site → engine | 0.1.0 (draft) |
| `finals.schema.json` | engine → site | 0.1.0 (draft) |
| `frame.schema.json` | engine → site (uat, previews) | 0.1.0 (draft) |

## API

All API routes are served by the Worker under `/api/*` (`worker/`). Responses are JSON, and errors look like
`{"error": "<code>", ...}`.

| Route | What it does |
|---|---|
| `GET /api/health` | Reports which bindings exist, whether intake is configured, the site mode (`production` or `rehearsal`) and the public Turnstile site key the report form needs. Never returns secrets. |
| `POST /api/reports` | Accepts one in-raid report. The body holds the player fields of `report.schema.json` plus `turnstile_token`. The Worker sets `id`, `submitted_at` and `client`, and `read_at` to `submitted_at` when the body has none: the form sends a read time only when the player picks one, so a device clock running fast can't put "now" in the future (#150). A `read_at` more than 5 minutes after the Worker's clock is `invalid_report` at `#/read_at`. Responses: `201 {"id"}`, or `400` (`bad_json`, `unknown_fields`, `invalid_report`), `403` (`cross_origin`, `turnstile_failed`), `413`, `415`, `429` (`rate_limited`), `503` (`intake_not_configured`). Outside the published season's ranked window (`starts_at` to the last minute of `ends_at`), or for another season: `403` (`closed`). |
| `POST /api/finals` | Accepts one final result for the published season, or for the season before it while `season.json` carries it as `previous`, from that season's close until the survey window ends (END + 20 days, 23:59 JST), or earlier at the minute `season.json` names as `finals_close_at`. The body holds the player fields of `final-report.schema.json` (no `read_at`) plus a random `browser_id` the page keeps in localStorage and `turnstile_token`. It is stored in its own table, `final_reports`, apart from the in-raid reports: those tune the running season, final results are our record of where each server ended and feed later seasons. Same responses as `/api/reports`; `403` (`closed`) outside the window. |
| `POST /api/feedback` | Accepts one piece of feedback from the page's feedback dialog (#133), opened from the footer. The body is `{types, text, season, server, lang, revision, state, turnstile_token}` and nothing else: `types` a list of `numbers` / `display` / `idea` / `other` (may be empty), `text` required, `server` one of the six codes, `lang` one of the six UI languages, `state` one of the season states, `season` and `revision` whole numbers (`season`, `revision` and `state` may be `null`). The Worker strips control characters from the text (newlines kept), normalises it to NFC and refuses it empty or over 1500 characters (code points). Then Turnstile, then at most 5 an hour per rate key (the reports' key), then one row in its own table, `feedback`, through bound parameters only. No IP address is stored. The engine pulls new rows on its own runs and turns them into issues in its private repository; the Worker holds no GitHub token. Responses: `201 {"id"}`, `400` (`bad_json`, `unknown_fields`, `invalid_feedback`), `403` (`cross_origin`, `turnstile_failed`), `413`, `415`, `429` (`rate_limited`), `503` (`intake_not_configured`). |
| `POST /api/checks` | Records one damage a player looked up in the checker during the live raid (#100), in its own table, `checks` (`check.schema.json`). The body is `{server, season, damage}`, nothing else. No Turnstile, so it is low-trust data the engine may read only as a hint. The Worker adds `id`, `checked_at` and the network's `season_key` (the same key its reports carry), stores the same key, server and damage once within 6 hours, and at most 30 checks per key an hour. Responses: `201 {"id"}`, `204` (a repeat or over the hourly limit, nothing stored), `400`, `403` (`closed`: outside the ranked window or another season), `503`. The page sends one request per distinct damage, once it has stayed put for a moment (never per keystroke), not on a frozen clock, and ignores every answer. |
| `GET /api/outbox/<key>.json` | Serves a document the engine published to R2, e.g. `season.json`. Keys are lowercase paths. Responses are cached for 30 seconds and carry an ETag, so a matching `If-None-Match` gets a `304`. The Worker keeps each document in the colo's edge cache (Cache API) and answers conditional requests from it, because the bucket is in eastern North America and an R2 read costs 150–350 ms from Europe and Asia. A copy younger than 30 seconds is served as is (`X-Outbox-Cache: hit`). A copy up to 10 minutes old is served at once while R2 is read again in the background (`stale`). Anything older, or nothing, is read from R2 first (`miss`). A "not published" answer is kept for 30 seconds only, so a newly published document shows up as fast as before. |
| `GET /api/latest/<server>.json` | The server's prediction for the season `season.json` names (`predictions/s<n>/<server>.json`, same body and ETag), so the page asks for it alongside `season.json` instead of after it. `404` when there is no season or no prediction yet, `400` (`bad_server`) for anything but `jp`, `kr`, `na`, `sea`, `tw`, `gb`. |
| `GET /api/now.json` | What the page checks again while it is open, in one request (#86): `{season, predictions, finals?}`, with `season.json` as published, every server's prediction for that season (`null` where none is published) cut to the fields the page reads, and from the close the season's `finals/s<n>.json` (`null` until published). The Worker puts the engine's own documents side by side through the same edge cache; no new contract. One ETag over the documents in it, so an unchanged check is a `304`. `404` without a season. `history.json` stays apart: it is large and changes once a season. The assembled response is kept in the colo's edge cache too, with the same hit / stale / miss rules, so a warm colo answers from one cache lookup (#136). On a miss the Worker reads `season.json` and the predictions of the season it last built the response for side by side, and reads again after `season.json` only when the season or the close has changed. |

- **Order of the intake checks:** request shape first, then the contract, then the Turnstile call, then the rate limit, then the insert. Nothing is stored unless every step passes.
- **Rate limiting:** at most 10 reports per hour per key. The key is SHA-256(`RATE_KEY_SALT`, UTC date, client network), so it changes every day. The address is never stored.
- **Client network:** every key is made from the client's network, not its full address: an IPv4 address as it is, an IPv6 address as its /64 (`clientNetwork` in `worker/reports.ts`). One connection is handed a whole /64, so the full address would make one player look like many.
- **One player's reports in a season:** each in-raid report also carries `season_key` (report contract 0.2.0), SHA-256(`RATE_KEY_SALT`, season, client network). It is the same all season and the same value that network's final result carries, so the engine can tell one player's reports from many players'. We keep no account or player id, so a key names a network, never a person.
- **Counting final results:** each final result carries two salted SHA-256 keys: the client network with the season (`season_key`, also its rate-limit key, 10 per hour) and the page's random browser id (`browser_key`). The engine counts results sharing either key as one player. Neither the address nor the browser id is stored.
- **Inbox schema:** the D1 table lives in `migrations/`. Apply new migrations with `npx wrangler d1 migrations apply einkk-inbox --remote`.
- **Secrets:** the Worker needs `TURNSTILE_SECRET` and `RATE_KEY_SALT`, set as Worker secrets (Production only).

## Footer feedback

Both footers open the same feedback dialog. The raid page reuses its health check and sends the displayed raid
details. The collection page requests `/api/health` only when the dialog opens. Its page details show the first
line of the message, for example `[collection] SR item 5/0 -> 15, kits 424/436/293` (R/SR/SSR). The line and
its newline count toward the 1500 code points. The three raid fields (`season`, `revision`, `state`) are null.
The required `server` uses the player's saved selection or the language default. The browser keeps drafts separately
in `einkk.feedback-draft` and `einkk.feedback-draft.collection` until sent. Ko-fi is a plain external link.

## Player tools worked out in the browser

`/tools/collection` (which Maintenance Kit to use on a Collection Item) requires no API calls for planning. The rules, the solver and the odds are in `src/lib/collection/` and run in the player's
browser, in a Web Worker so that a slow phone stays responsive. The browser stores the form in localStorage. When the
game changes a rate, `src/lib/collection/rules.ts` is the one place to change. The solver is SHIKI1255's (MIT):
`src/lib/collection/solver/README.md`.

## Hosting (free tiers)

| Piece | Where |
|---|---|
| Site | One Cloudflare Worker (`wrangler.jsonc`, named `einkk-app`) serves the Next.js static export in `out/` as static assets. It deploys on a published GitHub release (`.github/workflows/deploy.yml`, behind the `production` environment's approval), not on a merge (#33). The live numbers are fetched in the browser, so no rebuild is needed when they change. |
| Report intake and read API | The same Worker, under `/api/*`. Intake does Turnstile, rate limiting and validation against `contracts/`. The read API serves the outbox. Being on the same origin means no CORS. |
| Inbox | Cloudflare D1 |
| Outbox | Cloudflare R2 |
| Domain | `einkk.app`, a Workers custom domain (`routes` in `wrangler.jsonc`); `einkk-app.<account>.workers.dev` still answers. The Turnstile widget lists both hostnames. |
| Visit counts | Cloudflare Web Analytics, switched on in the dashboard (no code and no Worker request: the beacon reports to Cloudflare). Its beacon uses no cookies or local storage. The CSP in `public/_headers` lets it load from `static.cloudflareinsights.com` and report to `cloudflareinsights.com` (#119); `tests/headers.test.ts` guards both. |
| UAT | `uat.einkk.app`, its own Worker (`einkk-app-uat`, `env.uat` in `wrangler.jsonc`) with the preview bindings and `SITE_MODE=rehearsal`: the rehearsal site on a fixed address for testers. Deployed on every push to `main` (`.github/workflows/deploy.yml`), so a change is on uat before a release takes it to production. Its build also has the text-review preview at `/states` (`STATE_PREVIEW=1`, `src/preview/README.md`), which production never has. Between player tests it sits behind Cloudflare Access (owner only). |
| Previews | Every branch except `main` gets a Worker Preview (`wrangler preview`) bound to `einkk-inbox-dev` and `einkk-outbox-dev`, never the production inbox or outbox. Turnstile runs on its always-pass test keys there, and the preview secrets sit on the shared Preview base config. Previews are also the rehearsal site: the engine's rehearsal mode publishes a mock season to `einkk-outbox-dev` and reads reports from `einkk-inbox-dev`, and `SITE_MODE=rehearsal` puts a banner on the page. |

A static export keeps the site independent of server-side Next.js features. Next.js 16 is not yet officially
supported by the Workers adapters, and partial prerendering (`cacheComponents`) cannot be used in export mode.

## Releases (#33)

- A merge to `main` goes to uat only. Production changes when a GitHub release is published
  (`gh release create v<version> --target main --generate-notes`) and the `production`
  environment's reviewer approves the deploy.
- The engine repo (`bobmst/solo_raid_predict`) runs its production on its own latest release
  the same way, so the two move together. When a change touches `contracts/`, release this
  site first: it must accept the new documents before the engine publishes them.
- Inbox migrations (`migrations/`) are still applied by hand, before the release that needs
  them: `npx wrangler d1 migrations apply einkk-inbox --remote`.
- A redeploy of a release: run the Deploy workflow on its tag with target `production`.

## Open decisions

- How game data such as boss names and elements is credited on the site.
