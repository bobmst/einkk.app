import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkerEnv } from "./env";
import { cleanText, FEEDBACK_MAX_CHARS, FEEDBACK_PER_HOUR, handleFeedback } from "./feedback";
import worker from "./index";
import { rateKeyFor } from "./reports";

const NOW = new Date("2026-11-30T03:41:12Z");
const IP = "203.0.113.7";

interface Row {
  id: string; created_at: string; types: string; text: string; season: number | null; server: string;
  lang: string; revision: number | null; state: string | null; rate_key: string; turnstile: number;
}

// The one statement feedback.ts runs, against an in-memory table: an INSERT that only lands
// while the key has fewer than `limit` rows in the last hour. It also records every SQL text
// and its bound values, so a test can see the player's text never reaches the SQL itself.
class FakeD1 {
  rows: Row[] = [];
  statements: string[] = [];
  prepare(sql: string) {
    this.statements.push(sql);
    return {
      bind: (...args: unknown[]) => ({
        run: async () => {
          expect(sql).toContain("INSERT INTO feedback");
          expect(sql).toContain("COUNT(*)");
          const [id, created_at, types, text, season, server, lang, revision, state, rate_key, turnstile,
            key, earlierKey, since, limit] = args as [string, string, string, string, number | null, string,
            string, number | null, string | null, string, number, string, string, string, number];
          const n = this.rows.filter((r) => (r.rate_key === key || r.rate_key === earlierKey)
            && r.created_at > since).length;
          if (n >= limit) return { success: true, meta: { changes: 0 } };
          this.rows.push({ id, created_at, types, text, season, server, lang, revision, state, rate_key, turnstile });
          return { success: true, meta: { changes: 1 } };
        },
      }),
    };
  }
}

let db: FakeD1;
let env: WorkerEnv;
let turnstile: ReturnType<typeof vi.fn>;

beforeEach(() => {
  db = new FakeD1();
  env = { INBOX: db, OUTBOX: {}, TURNSTILE_SECRET: "secret", RATE_KEY_SALT: "salt", SITE_MODE: "production" } as unknown as WorkerEnv;
  turnstile = vi.fn(async () => Response.json({ success: true, hostname: "einkk.example" }));
  vi.stubGlobal("fetch", turnstile);
});
afterEach(() => vi.unstubAllGlobals());

const valid = {
  types: ["numbers"], text: "The KR line looks too high on day 3.", season: 44, server: "kr", lang: "en",
  revision: 12, state: "live", turnstile_token: "token",
};

function post(body: unknown, headers: Record<string, string> = {}) {
  return new Request("https://einkk.example/api/feedback", {
    method: "POST",
    headers: { "Content-Type": "application/json", "CF-Connecting-IP": IP, ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

describe("POST /api/feedback", () => {
  it("stores valid feedback with its page details, the hourly key and no IP", async () => {
    const response = await handleFeedback(post(valid), env, NOW);
    expect(response.status).toBe(201);
    const { id } = (await response.json()) as { id: string };
    expect(db.rows).toEqual([{
      id, created_at: "2026-11-30T03:41:12Z", types: '["numbers"]', text: valid.text, season: 44, server: "kr",
      lang: "en", revision: 12, state: "live", rate_key: await rateKeyFor("salt", IP, NOW), turnstile: 1,
    }]);
    expect(JSON.stringify(db.rows)).not.toContain(IP);
  });

  it("is routed by the Worker", async () => {
    const response = await worker.fetch(post(valid), env);
    expect(response.status).toBe(201);
    expect(db.rows).toHaveLength(1);
  });

  it("takes feedback with no type and a page that had no season or forecast", async () => {
    const response = await handleFeedback(post({ text: "Hello", server: "jp", lang: "ja", turnstile_token: "t" }), env, NOW);
    expect(response.status).toBe(201);
    expect(db.rows[0]).toMatchObject({ types: "[]", season: null, revision: null, state: null });
  });

  it("stores the types in the dialog's order, whatever order they came in", async () => {
    await handleFeedback(post({ ...valid, types: ["other", "numbers", "display"] }), env, NOW);
    expect(db.rows[0].types).toBe('["numbers","display","other"]');
  });

  it("rejects a field the dialog never sends, before calling Turnstile", async () => {
    const response = await handleFeedback(post({ ...valid, email: "a@b.example" }), env, NOW);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "unknown_fields", fields: ["email"] });
    expect(turnstile).not.toHaveBeenCalled();
    expect(db.rows).toHaveLength(0);
  });

  it.each([
    ["a type outside the list", { types: ["bug"] }, "#/types"],
    ["the same type twice", { types: ["idea", "idea"] }, "#/types"],
    ["types that aren't a list", { types: "idea" }, "#/types"],
    ["a server outside the six", { server: "cn" }, "#/server"],
    ["a language outside the six", { lang: "fr" }, "#/lang"],
    ["a state outside the four", { state: "open" }, "#/state"],
    ["a season that isn't a whole number", { season: 44.5 }, "#/season"],
    ["a season sent as text", { season: "44" }, "#/season"],
    ["a negative revision", { revision: -1 }, "#/revision"],
    ["text that isn't a string", { text: 42 }, "#/text"],
  ])("rejects %s, before calling Turnstile", async (_, change, at) => {
    const response = await handleFeedback(post({ ...valid, ...change }), env, NOW);
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: string; errors: { at: string }[] };
    expect(body.error).toBe("invalid_feedback");
    expect(body.errors.map((e) => e.at)).toContain(at);
    expect(turnstile).not.toHaveBeenCalled();
    expect(db.rows).toHaveLength(0);
  });

  it("rejects empty text, and text that is only whitespace or control characters", async () => {
    for (const text of ["", "   \n  ", "\u0000\u0007\t"]) {
      const response = await handleFeedback(post({ ...valid, text }), env, NOW);
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ errors: [{ at: "#/text", rule: "minLength" }] });
    }
    expect(db.rows).toHaveLength(0);
  });

  it("counts the limit in characters, not UTF-16 units, in every script", async () => {
    // 1500 emoji are 3000 UTF-16 units: still inside the limit
    expect((await handleFeedback(post({ ...valid, text: "😀".repeat(FEEDBACK_MAX_CHARS) }), env, NOW)).status).toBe(201);
    expect((await handleFeedback(post({ ...valid, text: "数".repeat(FEEDBACK_MAX_CHARS) }), env, NOW)).status).toBe(201);
    const response = await handleFeedback(post({ ...valid, text: "a".repeat(FEEDBACK_MAX_CHARS + 1) }), env, NOW);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ errors: [{ at: "#/text", rule: "maxLength" }] });
    expect(db.rows).toHaveLength(2);
  });

  it("strips control characters, keeps newlines and stores NFC", async () => {
    const text = "line one\r\nline\u0000 two\u001b[31m\rthree\u0085\tend é";
    expect((await handleFeedback(post({ ...valid, text }), env, NOW)).status).toBe(201);
    expect(db.rows[0].text).toBe("line one\nline two[31m\nthreeend é");
    expect(cleanText("é")).toBe("é");
  });

  it("stores SQL-looking text verbatim, only as a bound value", async () => {
    const text = "'); DROP TABLE feedback; -- \" OR 1=1; SELECT * FROM reports";
    expect((await handleFeedback(post({ ...valid, text }), env, NOW)).status).toBe(201);
    expect(db.rows[0].text).toBe(text);
    expect(db.statements.every((sql) => !sql.includes("DROP") && !sql.includes("OR 1=1"))).toBe(true);
  });

  it(`takes ${FEEDBACK_PER_HOUR} an hour from one network, then 429, and the next hour again`, async () => {
    for (let i = 0; i < FEEDBACK_PER_HOUR; i++) {
      expect((await handleFeedback(post(valid), env, NOW)).status).toBe(201);
    }
    const over = await handleFeedback(post(valid), env, NOW);
    expect(over.status).toBe(429);
    expect(await over.json()).toEqual({ error: "rate_limited" });
    expect((await handleFeedback(post(valid, { "CF-Connecting-IP": "198.51.100.9" }), env, NOW)).status).toBe(201);
    expect((await handleFeedback(post(valid), env, new Date(NOW.getTime() + 3_601_000))).status).toBe(201);
  });

  it("stores nothing when Turnstile fails, or can't be reached", async () => {
    turnstile.mockResolvedValueOnce(Response.json({ success: false }));
    const failed = await handleFeedback(post(valid), env, NOW);
    expect(failed.status).toBe(403);
    expect(await failed.json()).toEqual({ error: "turnstile_failed" });
    turnstile.mockRejectedValueOnce(new TypeError("fetch failed"));
    expect((await handleFeedback(post(valid), env, NOW)).status).toBe(403);
    // a pass issued on another host doesn't count in production
    turnstile.mockResolvedValueOnce(Response.json({ success: true, hostname: "elsewhere.example" }));
    expect((await handleFeedback(post(valid), env, NOW)).status).toBe(403);
    expect((await handleFeedback(post({ ...valid, turnstile_token: undefined }), env, NOW)).status).toBe(403);
    expect(db.rows).toHaveLength(0);
  });

  it("answers 503 without the intake secrets, and refuses other methods and origins", async () => {
    const bare = { ...env, TURNSTILE_SECRET: undefined } as WorkerEnv;
    expect((await handleFeedback(post(valid), bare, NOW)).status).toBe(503);
    expect((await handleFeedback(new Request("https://einkk.example/api/feedback"), env, NOW)).status).toBe(405);
    expect((await handleFeedback(post(valid, { Origin: "https://evil.example" }), env, NOW)).status).toBe(403);
    expect(db.rows).toHaveLength(0);
  });
});
