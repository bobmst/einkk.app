// What the player typed on the collection page, kept in this browser only (localStorage). Anything
// unreadable, from an older version or edited by hand, falls back to the defaults field by field.
import { ITEMS, MAX_LEVEL, RULES, TARGETS, type Item, type Target } from "./rules";
import { MATERIALS, type Material, type Request } from "./plan";

/** Fields as typed, so an empty or half-typed one stays as it is. Each item keeps its own progress. */
export interface Form {
  item: Item;
  at: Record<Item, { level: string; exp: string; target: Target }>;
  kits: Record<Material, string>;
}
export type View = "icons" | "percent";

export const MAX_KITS = 999_999;
export const maxExp = (item: Item) => RULES[item].exp_per_level - RULES[item].exp_step;

export const DEFAULT_FORM: Form = {
  item: "SR",
  at: { R: { level: "0", exp: "0", target: 15 }, SR: { level: "0", exp: "0", target: 15 } },
  kits: { R: "", SR: "", SSR: "" },
};

/** A whole number as typed (full-width digits and separators too), "" as 0, or null. */
export function whole(typed: string): number | null {
  const s = typed.normalize("NFKC").replace(/[\s,]/g, "");
  return s === "" ? 0 : /^\d{1,9}$/.test(s) ? Number(s) : null;
}

export type Field = "level" | "exp" | Material;
/** The request the form asks for, or which fields are wrong. */
export function read(form: Form): { request: Request; wrong: null } | { request: null; wrong: Set<Field> } {
  const { item } = form, { target, ...at } = form.at[item];
  const wrong = new Set<Field>();
  const level = whole(at.level);
  // a finished item has no EXP: whatever the field still says doesn't matter
  const exp = level === MAX_LEVEL ? 0 : whole(at.exp);
  if (level === null || level > MAX_LEVEL) wrong.add("level");
  if (exp === null || exp > maxExp(item) || exp % RULES[item].exp_step) wrong.add("exp");
  const kits = { R: 0, SR: 0, SSR: 0 };
  for (const m of MATERIALS) {
    const n = whole(form.kits[m]);
    if (n === null || n > MAX_KITS) wrong.add(m);
    else kits[m] = n;
  }
  if (wrong.size) return { request: null, wrong };
  return { request: { item, start: { level: level!, exp: exp! }, target, kits }, wrong: null };
}

/** What the empty form asks for. */
export const DEFAULT_REQUEST = read(DEFAULT_FORM).request as Request;

const KEY = "collection.v1", VIEW_KEY = "collection.view";

const field = (value: unknown, fallback: string) =>
  typeof value === "string" && value.length <= 12 ? value : fallback;
const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" ? value as Record<string, unknown> : {};

export function parseForm(saved: string | null): Form {
  let raw: Record<string, unknown> = {};
  try {
    raw = object(JSON.parse(saved ?? "null"));
  } catch {}
  const at = object(raw.at), kits = object(raw.kits);
  const one = (item: Item) => {
    const a = object(at[item]), d = DEFAULT_FORM.at[item];
    return { level: field(a.level, d.level), exp: field(a.exp, d.exp),
      target: TARGETS.find((x) => x === a.target) ?? d.target };
  };
  return {
    item: ITEMS.find((x) => x === raw.item) ?? DEFAULT_FORM.item,
    at: { R: one("R"), SR: one("SR") },
    kits: { R: field(kits.R, ""), SR: field(kits.SR, ""), SSR: field(kits.SSR, "") },
  };
}

// External stores (React's useSyncExternalStore), like the language: the static export renders the
// defaults and the browser switches right after hydration.
function store<T>(key: string, fallback: T, parse: (saved: string | null) => T, print: (value: T) => string) {
  let value: T | undefined;
  const listeners = new Set<() => void>();
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    get(): T {
      if (value === undefined) {
        let saved: string | null = null;
        try {
          saved = localStorage.getItem(key);
        } catch {}
        value = parse(saved);
      }
      return value;
    },
    server: () => fallback,
    set(next: T) {
      value = next;
      try {
        localStorage.setItem(key, print(next));
      } catch {}
      listeners.forEach((listener) => listener());
    },
  };
}

export const formStore = store<Form>(KEY, DEFAULT_FORM, parseForm, JSON.stringify);
export const viewStore = store<View>(VIEW_KEY, "icons", (s) => (s === "percent" ? "percent" : "icons"), String);

