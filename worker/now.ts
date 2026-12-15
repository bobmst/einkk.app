// GET /api/now.json: everything the page checks again while it is open, in one
// request (#86): season.json, every server's prediction for that season, and from
// the close the season's finals. Not a new document: the Worker puts the engine's
// own documents side by side, read through the same edge cache as /api/outbox
// (outbox.ts), so the contracts in contracts/ stay the only shapes the engine
// publishes. history.json is not in it: it is large, changes once a season, and
// the page reads it once on open.
//
// A prediction carries only the fields the page reads (PAGE_FIELDS): the rest of
// the document (inputs, dq, run_id, ...) stays in /api/outbox for whoever wants it.
//
// One ETag covers the response, derived from the ETags of the documents in it, so
// a page whose copy is current gets a 304 with no body.
//
// The assembled response is kept in this colo's edge cache too (#136), so a warm
// colo answers from one cache lookup. It follows the documents' rules (outbox.ts):
// served while younger than MAX_AGE_SECONDS (hit); up to STALE_SECONDS, served at
// once while every document is read again from R2 behind the response (stale); past
// that, or with a document not published (kept MAX_AGE_SECONDS only, never stale),
// or once the close has passed since it was built (finals join it), built again
// (miss). Its age is that of the oldest document in it.
//
// A miss reads season.json and the predictions of the season this colo last built
// now.json for side by side, one round trip to the bucket instead of two; only if
// season.json names another season, or the close has passed in between, are the
// right documents read after it. For that the entry outlives the stale window
// (HINT_SECONDS) as a hint only: it is never served past STALE_SECONDS.
import type { WorkerEnv } from "./env";
import { error } from "./http";
import { type CacheState, edgeCache, MAX_AGE_SECONDS, type Read, readFresh, readOutbox, STALE_SECONDS } from "./outbox";
import { throughMinute } from "../src/lib/windows";

export const SERVERS = ["jp", "kr", "na", "sea", "tw", "gb"] as const;

/** The prediction fields the page reads (src/lib/outbox.ts Prediction); the rest isn't sent here. */
export const PAGE_FIELDS = ["schema_version", "revision", "issued_at", "season", "server", "state", "prediction",
  "band", "cells", "rank_cells", "bands", "residuals", "shadow_nowcast"] as const;   // schema_version: the page's guard (#90)

/** How long a colo keeps its last now.json as a hint of the season to read (never served past STALE_SECONDS). */
export const HINT_SECONDS = 7 * 24 * 3600;

// The cache entry's own headers: never sent to a client.
const FETCHED = "X-Now-Fetched";        // when the oldest document in it was read from R2, ms
const SEASON = "X-Now-Season";
const ENDS_AT = "X-Now-Ends-At";        // season.json's ends_at, "" when it has none
const ENDED = "X-Now-Ended";            // "1" when built after the close (finals in it)
const PARTIAL = "X-Now-Partial";        // "1" when a document in it isn't published

const pick = (doc: Record<string, unknown>) =>
  Object.fromEntries(PAGE_FIELDS.filter((f) => f in doc).map((f) => [f, doc[f]]));

async function tag(parts: string[]): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(parts.join("\n")));
  return `"${[...new Uint8Array(digest).slice(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("")}"`;
}

const closed = (endsAt: unknown, now: number) =>
  Boolean(endsAt) && now >= throughMinute(endsAt as string);

type Reader = (key: string) => Promise<Read>;

/** The season a colo last built now.json for. */
interface Hint {
  season: number;
  endsAt: string;
}

interface Built extends Hint {
  body: string;
  etag: string;
  cache: CacheState;
  fetched: number;
  ended: boolean;
  partial: boolean;
}

// cache keys this isolate is already refreshing, so a burst of stale answers costs one set of R2 reads
const refreshing = new Set<string>();

export async function handleNow(request: Request, env: WorkerEnv, ctx?: ExecutionContext,
  now = Date.now()): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") return error(405, "method_not_allowed");
  const origin = new URL(request.url).origin;
  const cache = edgeCache();
  const cacheKey = `${origin}/api/now.json`;
  const cached = cache ? await cache.match(cacheKey) : undefined;
  let hint: Hint | null = null;
  if (cache && cached) {
    const h = cached.headers;
    const season = Number(h.get(SEASON));
    if (Number.isInteger(season)) hint = { season, endsAt: h.get(ENDS_AT) ?? "" };
    const age = Date.now() - Number(h.get(FETCHED));
    const current = hint !== null && closed(hint.endsAt, now) === (h.get(ENDED) === "1");
    const etag = h.get("ETag") ?? "";
    if (current && age < MAX_AGE_SECONDS * 1000) return respond(request, etag, "hit", await cached.text());
    if (current && h.get(PARTIAL) !== "1" && age < STALE_SECONDS * 1000) {
      if (!refreshing.has(cacheKey)) {
        refreshing.add(cacheKey);
        // every document from R2, not from this colo's copies, which are as old as this one;
        // a failed refresh leaves the copy as it is: the next request past MAX_AGE tries again
        const refresh = assemble((key) => readFresh(env, origin, key), hint, now)
          .then((built) => built instanceof Response ? cache.delete(cacheKey).then(() => {}) : store(cache, cacheKey, built))
          .catch(() => {})
          .finally(() => refreshing.delete(cacheKey));
        if (ctx) ctx.waitUntil(refresh); else await refresh;
      }
      return respond(request, etag, "stale", await cached.text());
    }
  }

  const built = await assemble((key) => readOutbox(env, ctx, origin, key), hint, now);
  if (built instanceof Response) return built;
  if (cache) {
    const put = store(cache, cacheKey, built);
    if (ctx) ctx.waitUntil(put); else await put;
  }
  return respond(request, built.etag, built.cache, built.body);
}

/** The predictions (and from the close the finals) of one season. */
const documents = (read: Reader, season: number, ended: boolean) => Promise.all([
  Promise.all(SERVERS.map((s) => read(`predictions/s${season}/${s}.json`))),
  ended ? read(`finals/s${season}.json`) : null,
]);

/** now.json from the documents `read` gives, or the error response it answers with. */
async function assemble(read: Reader, hint: Hint | null, now: number): Promise<Built | Response> {
  const seasonReading = read("season.json");
  const guess = hint ? documents(read, hint.season, closed(hint.endsAt, now)) : null;
  guess?.catch(() => {});                 // unused when season.json turns out otherwise
  const seasonRead = await seasonReading;
  if ("missing" in seasonRead) return error(404, "not_found", {}, { "X-Outbox-Cache": seasonRead.cache });
  const season = JSON.parse(seasonRead.body) as { season?: unknown; ends_at?: string | null };
  if (!Number.isInteger(season.season)) return error(502, "bad_season");
  const number = season.season as number;
  const ended = closed(season.ends_at, now);

  const [predictions, finals] = guess && hint?.season === number && closed(hint.endsAt, now) === ended
    ? await guess
    : await documents(read, number, ended);
  const reads = [seasonRead, ...predictions, ...(finals ? [finals] : [])];
  const etag = await tag([String(ended), ...reads.map((r) => ("missing" in r ? "-" : r.etag))]);

  const body: Record<string, unknown> = {
    season: JSON.parse(seasonRead.body),
    predictions: Object.fromEntries(SERVERS.map((s, i) => {
      const r = predictions[i];
      return [s, "missing" in r ? null : pick(JSON.parse(r.body) as Record<string, unknown>)];
    })),
  };
  if (finals) body.finals = "missing" in finals ? null : JSON.parse(finals.body);
  return {
    body: JSON.stringify(body),
    etag,
    cache: reads.some((r) => r.cache === "miss") ? "miss" : reads.some((r) => r.cache === "stale") ? "stale" : "hit",
    fetched: Math.min(...reads.map((r) => r.fetched)),
    season: number,
    endsAt: typeof season.ends_at === "string" ? season.ends_at : "",
    ended,
    partial: reads.some((r) => "missing" in r),
  };
}

function store(cache: Cache, cacheKey: string, built: Built): Promise<void> {
  return cache.put(cacheKey, new Response(built.body, {
    headers: {
      "Cache-Control": `public, max-age=${HINT_SECONDS}`,
      ETag: built.etag,
      [FETCHED]: String(built.fetched),
      [SEASON]: String(built.season),
      [ENDS_AT]: built.endsAt,
      [ENDED]: built.ended ? "1" : "0",
      [PARTIAL]: built.partial ? "1" : "0",
    },
  }));
}

function respond(request: Request, etag: string, cache: CacheState, body: string): Response {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": `public, max-age=${MAX_AGE_SECONDS}`,
    ETag: etag,
    "X-Content-Type-Options": "nosniff",
    "X-Outbox-Cache": cache,
  };
  const noneMatch = request.headers.get("If-None-Match");
  // weak comparison: Cloudflare weakens the ETag when it compresses the response
  const weak = (t: string) => t.trim().replace(/^W\//, "");
  if (noneMatch !== null && (noneMatch.trim() === "*" || noneMatch.split(",").some((t) => weak(t) === etag))) {
    return new Response(null, { status: 304, headers });
  }
  if (request.method === "HEAD") return new Response(null, { headers });
  return new Response(body, { headers });
}
