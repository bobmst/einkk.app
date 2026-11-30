import { afterEach, describe, expect, it, vi } from "vitest";
import type { WorkerEnv } from "./env";
import { handleNow, HINT_SECONDS, PAGE_FIELDS, SERVERS } from "./now";
import { MAX_AGE_SECONDS, STALE_SECONDS } from "./outbox";

const UPLOADED = new Date("2026-11-14T03:00:00Z");
const SEASON = { schema_version: "0.4.0", season: 43, starts_at: "2026-11-13T20:00:00Z",
  ends_at: "2026-11-18T19:59:00Z", state: "live", survey: null };
const LIVE = Date.parse("2026-11-15T00:00:00Z");
const CLOSED = Date.parse("2026-11-18T21:00:00Z");

const prediction = (server: string) => ({
  schema_version: "0.8.0", run_id: "r1", revision: 3, issued_at: "2026-11-15T00:03:00Z", season: 43, server,
  model_version: "2.4.1", code_sha: "abc", state: { raid_day: 2 }, target: "3%", prediction: 200,
  band: { lo: 190, hi: 210, level: 0.9, method: "conformal_walk_forward" }, cells: [], bands: [],
  residuals: [{ season: 42, error_pct: 1.2 }], provisional: false, inputs: { anchors: [] }, dq: { ok: true },
});

// R2's get(); `slowSeason` holds season.json back, to see what is read while it is on its way
function bucket(objects: Record<string, { body: unknown; etag: string }>, slowSeason = false) {
  const reads: string[] = [];
  const env = {
    OUTBOX: {
      get: async (key: string) => {
        reads.push(key);
        if (slowSeason && key === "season.json") {
          await new Promise((r) => setTimeout(r, 5));
          reads.push("season.json done");
        }
        const o = objects[key];
        return o ? { httpEtag: o.etag, uploaded: UPLOADED, text: async () => JSON.stringify(o.body) } : null;
      },
    },
  } as unknown as WorkerEnv;
  return { env, reads };
}

type Objects = Record<string, { body: unknown; etag: string }>;

const published = (extra: Objects = {}): Objects => ({
  "season.json": { body: SEASON, etag: '"s1"' },
  ...Object.fromEntries(SERVERS.filter((s) => s !== "sea")
    .map((s) => [`predictions/s43/${s}.json`, { body: prediction(s), etag: `"${s}1"` }])),
  ...extra,
});

const get = (env: WorkerEnv, at: number, init: RequestInit = {}) =>
  handleNow(new Request("https://einkk.example/api/now.json", init), env, undefined, at);

describe("GET /api/now.json", () => {
  it("puts the season and every server's forecast in one response, null where none is published", async () => {
    const { env, reads } = bucket(published());
    const response = await get(env, LIVE);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=30");
    const body = await response.json() as { season: unknown; predictions: Record<string, unknown>; finals?: unknown };
    expect(body.season).toEqual(SEASON);
    expect(Object.keys(body.predictions)).toEqual([...SERVERS]);
    expect(body.predictions.sea).toBeNull();
    expect("finals" in body).toBe(false);                            // before the close: not read at all
    expect(reads).not.toContain("finals/s43.json");
  });

  it("sends only the prediction fields the page reads", async () => {
    const { env } = bucket(published());
    const body = await (await get(env, LIVE)).json() as { predictions: Record<string, Record<string, unknown>> };
    expect(Object.keys(body.predictions.jp).sort()).toEqual(
      PAGE_FIELDS.filter((f) => f in prediction("jp")).sort());
    expect(body.predictions.jp.schema_version).toBe("0.8.0");            // the page's version guard (#90)
    for (const dropped of ["inputs", "dq", "run_id", "model_version", "code_sha"]) {
      expect(body.predictions.jp).not.toHaveProperty(dropped);
    }
  });

  it("adds the season's finals from the close, null until they are published", async () => {
    const finals = { season: 43, settles_at: "2026-11-19T08:00:00Z", settled: false, servers: [] };
    const without = await (await get(bucket(published()).env, CLOSED)).json() as { finals?: unknown };
    expect(without.finals).toBeNull();
    const withFinals = await (await get(bucket(published({ "finals/s43.json": { body: finals, etag: '"f1"' } })).env,
      CLOSED)).json() as { finals?: unknown };
    expect(withFinals.finals).toEqual(finals);
  });

  it("answers 304 to its own ETag, weak or strong, and a new one once any document changes", async () => {
    const { env } = bucket(published());
    const etag = (await get(env, LIVE)).headers.get("ETag") as string;
    expect(etag).toMatch(/^"[0-9a-f]{32}"$/);
    const again = await get(env, LIVE, { headers: { "If-None-Match": `W/${etag}` } });
    expect(again.status).toBe(304);
    expect(await again.text()).toBe("");
    expect((await get(env, LIVE, { headers: { "If-None-Match": `"other", ${etag}` } })).status).toBe(304);
    const moved = bucket(published({ "predictions/s43/kr.json": { body: prediction("kr"), etag: '"kr2"' } })).env;
    expect((await get(moved, LIVE, { headers: { "If-None-Match": etag } })).status).toBe(200);
    expect((await get(env, CLOSED, { headers: { "If-None-Match": etag } })).status).toBe(200);   // finals now in it
  });

  it("is a 404 without a season, a 502 on an unreadable one, and GET or HEAD only", async () => {
    expect((await get(bucket({}).env, LIVE)).status).toBe(404);
    expect((await get(bucket({ "season.json": { body: { season: "x" }, etag: '"s"' } }).env, LIVE)).status).toBe(502);
    expect((await get(bucket(published()).env, LIVE, { method: "POST" })).status).toBe(405);
    const head = await get(bucket(published()).env, LIVE, { method: "HEAD" });
    expect(head.status).toBe(200);
    expect(await head.text()).toBe("");
  });
});

describe("GET /api/now.json from the edge cache (#136)", () => {
  // the Workers Cache API as the Worker uses it, entries dropped at their max-age
  function fakeCache() {
    const entries = new Map<string, { response: Response; until: number }>();
    const matches: string[] = [];
    vi.stubGlobal("caches", {
      default: {
        match: async (key: string) => {
          matches.push(key);
          const e = entries.get(key);
          return e && Date.now() < e.until ? e.response.clone() : undefined;
        },
        put: async (key: string, response: Response) => {
          const age = Number(/max-age=(\d+)/.exec(response.headers.get("Cache-Control") ?? "")?.[1]);
          entries.set(key, { response, until: Date.now() + age * 1000 });
        },
        delete: async (key: string) => entries.delete(key),
      },
    });
    return { entries, matches };
  }
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
  const NOW_KEY = "https://einkk.example/api/now.json";
  const at = (ms: number) => vi.setSystemTime(ms);
  const fetchNow = (env: WorkerEnv, init: RequestInit = {}, ctx?: ExecutionContext) =>
    handleNow(new Request("https://einkk.example/api/now.json", init), env, ctx);
  const SEASON_44 = { ...SEASON, season: 44, starts_at: "2026-12-13T20:00:00Z", ends_at: "2026-12-18T19:59:00Z",
    state: "upcoming" };
  // every server published: a response with a document missing is never served stale
  const full = () => published({ "predictions/s43/sea.json": { body: prediction("sea"), etag: '"sea1"' } });
  const predictionReads = (reads: string[]) => reads.filter((k) => k.startsWith("predictions/"));

  it("answers a warm colo from one cache lookup, byte for byte what it built, 304s included", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    at(LIVE);
    const uncached = await (await get(bucket(published()).env, LIVE)).text();
    const { entries, matches } = fakeCache();
    const { env, reads } = bucket(published());
    const first = await fetchNow(env);
    expect(first.headers.get("X-Outbox-Cache")).toBe("miss");
    const etag = first.headers.get("ETag") as string;
    expect(await first.text()).toBe(uncached);                     // the same bytes as without the cache
    expect(entries.get(NOW_KEY)?.response.headers.get("Cache-Control")).toBe(`public, max-age=${HINT_SECONDS}`);
    expect(reads).toHaveLength(1 + SERVERS.length);

    at(LIVE + MAX_AGE_SECONDS * 1000 - 1);
    matches.length = 0;
    const second = await fetchNow(env);
    expect(second.headers.get("X-Outbox-Cache")).toBe("hit");
    expect(matches).toEqual([NOW_KEY]);                             // one lookup, no document read
    expect(await second.text()).toBe(uncached);
    expect(second.headers.get("ETag")).toBe(etag);
    expect(second.headers.get("Cache-Control")).toBe(`public, max-age=${MAX_AGE_SECONDS}`);
    expect([...second.headers.keys()].filter((h) => h.startsWith("x-now"))).toEqual([]);
    const notModified = await fetchNow(env, { headers: { "If-None-Match": `W/${etag}` } });
    expect(notModified.status).toBe(304);
    expect(await notModified.text()).toBe("");
    const head = await fetchNow(env, { method: "HEAD" });
    expect(head.status).toBe(200);
    expect(await head.text()).toBe("");
    expect(reads).toHaveLength(1 + SERVERS.length);
  });

  it("serves a copy older than MAX_AGE at once and reads every document from R2 behind it, once", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    fakeCache();
    const objects = full();
    const { env, reads } = bucket(objects);
    const pending: Promise<unknown>[] = [];
    const ctx = { waitUntil: (p: Promise<unknown>) => void pending.push(p) } as unknown as ExecutionContext;
    at(LIVE);
    const first = await fetchNow(env, {}, ctx);
    const etag = first.headers.get("ETag") as string;
    const old = await first.text();
    await Promise.all(pending.splice(0));
    reads.length = 0;

    objects["predictions/s43/kr.json"] = { body: { ...prediction("kr"), revision: 4 }, etag: '"kr2"' };  // a new run
    at(LIVE + MAX_AGE_SECONDS * 1000 + 1);
    const stale = await fetchNow(env, {}, ctx);
    expect(stale.headers.get("X-Outbox-Cache")).toBe("stale");
    expect(await stale.text()).toBe(old);                          // the copy, not a wait on R2
    expect(stale.headers.get("ETag")).toBe(etag);
    const conditional = await fetchNow(env, { headers: { "If-None-Match": etag } }, ctx);
    expect(conditional.status).toBe(304);
    expect(conditional.headers.get("X-Outbox-Cache")).toBe("stale");
    expect(pending).toHaveLength(1);                               // one refresh for both
    await Promise.all(pending.splice(0));
    // from R2, though this colo still holds copies of the documents as old as the response
    expect([...reads].sort()).toEqual(["season.json", ...SERVERS.map((s) => `predictions/s43/${s}.json`)].sort());

    const after = await fetchNow(env, {}, ctx);
    expect(after.headers.get("X-Outbox-Cache")).toBe("hit");
    expect(after.headers.get("ETag")).not.toBe(etag);
    const body = await after.json() as { predictions: Record<string, { revision: number }> };
    expect(body.predictions.kr.revision).toBe(4);
  });

  it("keeps serving the copy when the refresh fails", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    fakeCache();
    const { env } = bucket(full());
    at(LIVE);
    const old = await (await fetchNow(env)).text();
    (env.OUTBOX as unknown as { get: () => Promise<never> }).get = async () => { throw new Error("R2 down"); };
    at(LIVE + MAX_AGE_SECONDS * 1000 + 1);
    const response = await fetchNow(env);
    expect(response.status).toBe(200);
    expect(response.headers.get("X-Outbox-Cache")).toBe("stale");
    expect(await response.text()).toBe(old);
  });

  it("builds it again once the copy is STALE_SECONDS old", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    fakeCache();
    const { env, reads } = bucket(published());
    at(LIVE);
    await fetchNow(env);
    reads.length = 0;
    at(LIVE + STALE_SECONDS * 1000);
    const response = await fetchNow(env);
    expect(response.headers.get("X-Outbox-Cache")).toBe("miss");
    expect(reads).toHaveLength(1 + SERVERS.length);
  });

  it("never serves stale a response with a document not yet published, so it shows up as fast as before", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    fakeCache();
    const objects = published();
    const { env } = bucket(objects);
    at(LIVE);
    expect((await (await fetchNow(env)).json() as { predictions: Record<string, unknown> }).predictions.sea).toBeNull();
    objects["predictions/s43/sea.json"] = { body: prediction("sea"), etag: '"sea1"' };
    at(LIVE + MAX_AGE_SECONDS * 1000 + 1);
    const response = await fetchNow(env);
    expect(response.headers.get("X-Outbox-Cache")).not.toBe("stale");
    expect((await response.json() as { predictions: Record<string, unknown> }).predictions.sea).not.toBeNull();
  });

  it("on a miss, reads the predictions of the season it last built for side by side with season.json", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    fakeCache();
    at(LIVE);
    await fetchNow(bucket(published()).env);
    at(LIVE + 2 * STALE_SECONDS * 1000);                            // a quiet colo: every document's copy gone
    const { env, reads } = bucket(published(), true);
    const response = await fetchNow(env);
    expect(response.headers.get("X-Outbox-Cache")).toBe("miss");
    // every prediction asked for before season.json came back, and nothing read twice
    expect(reads.indexOf("season.json done")).toBe(reads.length - 1);
    expect(predictionReads(reads)).toHaveLength(SERVERS.length);
    expect(await response.text()).toBe(await (await get(bucket(published()).env, Date.now())).text());
  });

  it("reads the new season's predictions after season.json when the season has turned", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    fakeCache();
    at(LIVE);
    await fetchNow(bucket(published()).env);
    at(LIVE + 2 * STALE_SECONDS * 1000);
    const turned = {
      ...published(),
      "season.json": { body: SEASON_44, etag: '"s2"' },
      ...Object.fromEntries(SERVERS.map((s) => [`predictions/s44/${s}.json`,
        { body: { ...prediction(s), season: 44 }, etag: `"${s}44"` }])),
    };
    const { env, reads } = bucket(turned, true);
    const response = await fetchNow(env);
    const body = await response.json() as { season: { season: number }; predictions: Record<string, { season: number }> };
    expect(body.season.season).toBe(44);
    expect(SERVERS.map((s) => body.predictions[s].season)).toEqual(SERVERS.map(() => 44));
    const done = reads.indexOf("season.json done");
    expect(reads.slice(0, done).filter((k) => k.startsWith("predictions/s43/"))).toHaveLength(SERVERS.length);
    expect(reads.slice(done).filter((k) => k.startsWith("predictions/s44/"))).toHaveLength(SERVERS.length);
    expect(response.headers.get("ETag")).toBe((await get(bucket(turned).env, Date.now())).headers.get("ETag"));
  });

  it("adds the finals once the close has passed, though the copy is younger than MAX_AGE", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    fakeCache();
    const finals = { season: 43, settles_at: "2026-11-19T08:00:00Z", settled: false, servers: [] };
    const objects = published({ "finals/s43.json": { body: finals, etag: '"f1"' } });
    const close = Date.parse(SEASON.ends_at) + 60_000;
    at(close - 1);
    const before = await fetchNow(bucket(objects).env);
    expect("finals" in (await before.clone().json() as object)).toBe(false);
    at(close);
    const { env, reads } = bucket(objects);
    const after = await fetchNow(env);
    expect(after.headers.get("ETag")).not.toBe(before.headers.get("ETag"));
    expect((await after.json() as { finals?: unknown }).finals).toEqual(finals);
    expect(reads).toContain("finals/s43.json");
    expect(predictionReads(reads)).toEqual([]);                    // the predictions' own copies still serve
  });

  it("reads the finals after season.json when it moves the close to before now", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    fakeCache();
    const finals = { season: 43, settles_at: "2026-11-16T08:00:00Z", settled: false, servers: [] };
    at(LIVE);
    await fetchNow(bucket(published()).env);
    at(LIVE + 2 * STALE_SECONDS * 1000);
    const early = { ...SEASON, ends_at: "2026-11-14T19:59:00Z", state: "closed" };   // ended early
    const { env, reads } = bucket(published({
      "season.json": { body: early, etag: '"s1b"' }, "finals/s43.json": { body: finals, etag: '"f1"' } }), true);
    const body = await (await fetchNow(env)).json() as { finals?: unknown };
    expect(body.finals).toEqual(finals);
    expect(reads.indexOf("finals/s43.json")).toBeGreaterThan(reads.indexOf("season.json done"));
  });

  it("drops its copy when a refresh finds no season, so the next request answers 404", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { entries } = fakeCache();
    const objects = full();
    const { env } = bucket(objects);
    at(LIVE);
    await fetchNow(env);
    delete objects["season.json"];
    at(LIVE + MAX_AGE_SECONDS * 1000 + 1);
    expect((await fetchNow(env)).headers.get("X-Outbox-Cache")).toBe("stale");
    expect(entries.has(NOW_KEY)).toBe(false);
    expect((await fetchNow(env)).status).toBe(404);
  });
});
