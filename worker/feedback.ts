// POST /api/feedback: one piece of player feedback into the D1 inbox's `feedback` table (#133).
//
// The page's feedback dialog sends the player's text, the types they picked and the page
// details it showed them; nothing else is taken. Every field is checked against a whitelist
// or a pattern, the text is cleaned (control characters out, newlines kept, NFC) and capped,
// and only then do the Turnstile call and the rate-limited insert run, as for reports.
// The engine pulls new rows on its own runs; the Worker holds no GitHub token.
import type { WorkerEnv } from "./env";
import { error, json } from "./http";
import { hourBefore, rateKeyFor, readFields, turnstilePassed, utcSeconds } from "./reports";

/** The most characters (code points, not UTF-16 units) a piece of feedback may hold, in every language. */
export const FEEDBACK_MAX_CHARS = 1500;
export const FEEDBACK_PER_HOUR = 5;
// 1500 code points of up to 4 UTF-8 bytes, JSON escapes and a Turnstile token fit well inside
const FEEDBACK_MAX_BYTES = 16_384;

export const FEEDBACK_TYPES = ["numbers", "display", "idea", "other"] as const;
export const FEEDBACK_SERVERS = ["jp", "kr", "na", "sea", "tw", "gb"] as const;
export const FEEDBACK_LANGS = ["en", "ja", "ko", "zhs", "zht", "es"] as const;
export const FEEDBACK_STATES = ["upcoming", "live", "measuring", "closed"] as const;

const REQUEST_FIELDS = new Set<string>(
  ["types", "text", "season", "server", "lang", "revision", "state", "turnstile_token"]);

export interface Feedback {
  types: string[];
  text: string;
  season: number | null;
  server: string;
  lang: string;
  revision: number | null;
  state: string | null;
}

// Every control character except the newline; a CR or CRLF becomes a newline first.
const CONTROL = /[\p{Cc}]/gu;

/** The text as stored: line breaks as \n, other control characters out, NFC, trimmed. */
export function cleanText(text: string): string {
  return text.replace(/\r\n?/g, "\n")
    .replace(CONTROL, (c) => (c === "\n" ? c : ""))
    .normalize("NFC")
    .trim();
}

const isInt = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
const oneOf = <T extends string>(v: unknown, allowed: readonly T[]): v is T =>
  typeof v === "string" && (allowed as readonly string[]).includes(v);

/** The stored feedback, or the fields that broke a rule (at most five). */
export function checkFeedback(fields: Record<string, unknown>): Feedback | { at: string; rule: string }[] {
  const broken: { at: string; rule: string }[] = [];
  const types = fields.types ?? [];
  if (!Array.isArray(types) || types.length > FEEDBACK_TYPES.length
    || !types.every((v) => oneOf(v, FEEDBACK_TYPES)) || new Set(types).size !== types.length) {
    broken.push({ at: "#/types", rule: "enum" });
  }
  let text = "";
  if (typeof fields.text !== "string") broken.push({ at: "#/text", rule: "type" });
  else {
    text = cleanText(fields.text);
    if (!text) broken.push({ at: "#/text", rule: "minLength" });
    else if ([...text].length > FEEDBACK_MAX_CHARS) broken.push({ at: "#/text", rule: "maxLength" });
  }
  const season = fields.season ?? null;
  if (season !== null && !isInt(season, 1, 9999)) broken.push({ at: "#/season", rule: "type" });
  const revision = fields.revision ?? null;
  if (revision !== null && !isInt(revision, 0, 1_000_000)) broken.push({ at: "#/revision", rule: "type" });
  if (!oneOf(fields.server, FEEDBACK_SERVERS)) broken.push({ at: "#/server", rule: "enum" });
  if (!oneOf(fields.lang, FEEDBACK_LANGS)) broken.push({ at: "#/lang", rule: "enum" });
  const state = fields.state ?? null;
  if (state !== null && !oneOf(state, FEEDBACK_STATES)) broken.push({ at: "#/state", rule: "enum" });
  if (broken.length) return broken.slice(0, 5);
  // stored in the dialog's order, whatever order they came in
  const picked = FEEDBACK_TYPES.filter((type) => (types as string[]).includes(type));
  return {
    types: picked, text, season: season as number | null, server: fields.server as string,
    lang: fields.lang as string, revision: revision as number | null, state: state as string | null,
  };
}

export async function handleFeedback(request: Request, env: WorkerEnv, now = new Date()): Promise<Response> {
  const fields = await readFields(request, REQUEST_FIELDS, FEEDBACK_MAX_BYTES);
  if (fields instanceof Response) return fields;
  if (!env.TURNSTILE_SECRET || !env.RATE_KEY_SALT) return error(503, "intake_not_configured");

  const feedback = checkFeedback(fields);
  if (Array.isArray(feedback)) return error(400, "invalid_feedback", { errors: feedback });

  const ip = request.headers.get("CF-Connecting-IP") ?? "";
  // previews run Cloudflare's always-pass test key, whose verdict names no real host
  const host = env.SITE_MODE === "production" ? new URL(request.url).hostname : null;
  if (!(await turnstilePassed(env.TURNSTILE_SECRET, fields.turnstile_token, ip, host))) {
    return error(403, "turnstile_failed");
  }
  const rateKey = await rateKeyFor(env.RATE_KEY_SALT, ip, now);
  // the hour's window can reach back into yesterday (UTC), whose rows carry yesterday's key
  const earlierKey = await rateKeyFor(env.RATE_KEY_SALT, ip, new Date(now.getTime() - 3_600_000));
  const id = crypto.randomUUID();
  // the limit is checked inside the INSERT, so parallel requests can't all slip under it
  const inserted = await env.INBOX.prepare(
    "INSERT INTO feedback (id, created_at, types, text, season, server, lang, revision, state, rate_key, turnstile) "
      + "SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? "
      + "WHERE (SELECT COUNT(*) FROM feedback WHERE rate_key IN (?, ?) AND created_at > ?) < ?",
  )
    .bind(id, utcSeconds(now), JSON.stringify(feedback.types), feedback.text, feedback.season,
      feedback.server, feedback.lang, feedback.revision, feedback.state, rateKey, 1,
      rateKey, earlierKey, hourBefore(now), FEEDBACK_PER_HOUR)
    .run();
  if (!inserted.meta.changes) return error(429, "rate_limited");
  return json({ id }, 201);
}
