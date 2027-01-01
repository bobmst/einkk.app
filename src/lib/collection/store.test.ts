// The collection page's saved fields: whatever is in the browser's storage, the page gets a usable form.
import { describe, expect, it } from "vitest";
import { DEFAULT_FORM, parseForm, read, whole, type Form } from "./store";

const form = (level: string, exp: string, r = "", item: Form["item"] = "SR"): Form => ({
  ...DEFAULT_FORM, item, at: { ...DEFAULT_FORM.at, [item]: { level, exp, target: 15 } }, kits: { R: r, SR: "", SSR: "" } });

describe("parseForm", () => {
  it.each([null, "", "{", "null", "7", "[]", '{"at":null,"kits":3}', '{"item":"SSR","at":{"SR":{"level":5}}}'])(
    "falls back to the defaults for %j", (saved) => expect(parseForm(saved)).toEqual(DEFAULT_FORM));
  it("keeps what it can read", () => {
    const got = parseForm('{"item":"R","at":{"R":{"level":"4","exp":{},"target":7}},"kits":{"SR":"70"}}');
    expect(got.item).toBe("R");
    expect(got.at.R).toEqual({ level: "4", exp: "0", target: 15 });
    expect(got.kits).toEqual({ R: "", SR: "70", SSR: "" });
  });
  it("reads back what it saved", () => {
    const f = form("7", "1200", "300");
    expect(parseForm(JSON.stringify(f))).toEqual(f);
  });
});

describe("read", () => {
  it("takes whole numbers as players type them", () => {
    expect(["1,200", " 40 ", "４０", "", "-5", "1.5", "abc"].map(whole)).toEqual([1200, 40, 40, 0, null, null, null]);
  });
  it.each([["16", "0", "", "level"], ["3", "1250", "", "exp"], ["3", "3000", "", "exp"], ["3", "0", "1000000", "R"]])(
    "level %s, EXP %s, R kits %s: %s is wrong", (level, exp, r, field) => {
      expect([...read(form(level, exp, r)).wrong!]).toEqual([field]);
    });
  it("limits an R item's EXP to its own level", () => {
    expect(read(form("3", "900", "", "R")).wrong).toBeNull();
    expect(read(form("3", "1000", "", "R")).wrong).not.toBeNull();
  });
  it("takes a finished item whatever its EXP field says", () => {
    expect(read(form("15", "1200")).request!.start).toEqual({ level: 15, exp: 0 });
  });
});
