// Every language says the same numbers: a string that takes a value prints it, except where a full
// upgrade is said in words (count and chance at target 15).
import { describe, expect, it } from "vitest";
import { LANGS } from "../i18n";
import { collectionText } from "./text";

describe.each(LANGS)("%s", (lang) => {
  const t = collectionText(lang) as unknown as Record<string, unknown>;
  const english = collectionText("en") as unknown as Record<string, unknown>;
  it("has the same keys as English, none empty", () => {
    expect(Object.keys(t).sort()).toEqual(Object.keys(english).sort());
    for (const v of Object.values(t)) expect(v).not.toBe("");
  });
  it.each(Object.keys(english).filter((k) => typeof english[k] === "function"))("%s prints every value", (key) => {
    const args = Array.from({ length: (english[key] as { length: number }).length }, (_, i) => 7001 + i);
    const out = (t[key] as (...a: unknown[]) => unknown)(...args);
    for (const a of args) expect(String(out)).toContain(String(a));
  });
});
