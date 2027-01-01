// @vitest-environment jsdom
// The collection page in use: it requests nothing until feedback opens, records and undoes results, and
// shows the same chart as marks or percentages.
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { work } from "@/lib/collection/plan";
import { DEFAULT_FORM, DEFAULT_REQUEST, formStore, viewStore, type Form } from "@/lib/collection/store";
import { langStore } from "@/lib/i18n";
import Providers from "../../providers";
import CollectionPlanner, { collectionLine } from "./planner";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLElement, unmount: () => void;
const fetched = vi.fn();

beforeEach(() => {
  localStorage.clear();
  langStore.set("en");
  viewStore.set("icons");
  window.fetch = fetched;
  fetched.mockReset();
});
afterEach(() => { unmount(); host.remove(); });

function open(form: Partial<Form>) {
  formStore.set({ ...DEFAULT_FORM, ...form });
  host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  unmount = () => act(() => root.unmount());
  act(() => root.render(createElement(Providers, null, createElement(CollectionPlanner, { first: { request: DEFAULT_REQUEST, work: work(DEFAULT_REQUEST) } }))));
}
const button = (name: string) => [...host.querySelectorAll("button")].find((b) => b.textContent === name)!;
const click = (name: string) => act(() => button(name).click());
const shown = (id: string) => host.querySelector(`[data-testid="${id}"]`)!.textContent;
const at = (level: string, exp: string): Form["at"] => ({ ...DEFAULT_FORM.at, SR: { level, exp, target: 15 } });

function enterTimes(value: string) {
  const input = [...host.querySelectorAll("label")].find((l) => l.textContent === "Attempts")!.control!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

it("records a result, uses 10 kits, and undoes it", () => {
  open({ at: at("5", "0"), kits: { R: "424", SR: "436", SSR: "293" } });
  expect(shown("use-now")).toBe("SR Maintenance Kit ×\u00a040");
  expect(shown("count")).toBe("6.4");
  expect(host.querySelector('tr[aria-current="true"]')!.textContent).toContain("0–1000");
  expect(host.textContent).toContain("Avg. kits to Lv. 15");
  click("All normal");
  expect(formStore.get().kits.SR).toBe("426");
  expect(formStore.get().at.SR).toMatchObject({ level: "5", exp: "500" });
  expect(shown("use-now")).toBe("SR Maintenance Kit ×\u00a030");
  click("Super on #1");
  expect(formStore.get().at.SR).toMatchObject({ level: "10", exp: "0" });
  expect(shown("use-now")).toBe("SSR Maintenance Kit ×\u00a010");
  expect(shown("count")).not.toBe("6.4");
  click("Undo");
  click("Undo");
  expect(formStore.get().kits.SR).toBe("436");
  expect(shown("use-now")).toBe("SR Maintenance Kit ×\u00a040");
  expect(shown("count")).toBe("6.4");
  expect(button("Undo").disabled).toBe(true);
  expect(fetched).not.toHaveBeenCalled();
});

it("its own row agrees with what to use now, wherever in the row it is", () => {
  // the row as a whole leans to SR kits here; at 0 EXP the plan takes an SSR kit
  open({ at: at("10", "0"), kits: { R: "424", SR: "436", SSR: "293" } });
  expect(shown("use-now")).toBe("SSR Maintenance Kit ×\u00a010");
  const best = () => host.querySelector('tr[aria-current="true"] td[data-top="true"]')!;
  expect(best().getAttribute("data-kit")).toBe("SSR");
  click("Percent");
  expect(best().getAttribute("data-kit")).toBe("SSR");
  expect(best().textContent).toBe("100%");
});

it("marks just the planned kit and records a batch of the chosen kit", () => {
  open({ at: at("5", "0"), kits: { R: "300", SR: "200", SSR: "0" } });
  expect(host.querySelectorAll('tr[aria-current="true"] td[data-top="true"]')).toHaveLength(1);
  const used = host.querySelector('[role="group"][aria-label="Kit used"]')!;
  act(() => used.querySelector<HTMLButtonElement>('button[value="SR"]')!.click());
  enterTimes("7");                                          // six SR kits reach the next phase
  expect(button("All normal").disabled).toBe(true);
  enterTimes("3");
  click("All normal");
  expect(formStore.get().kits).toMatchObject({ R: "300", SR: "170" });
  expect(formStore.get().at.SR).toMatchObject({ level: "5", exp: "1500" });
  click("Undo");
  expect(formStore.get().kits.SR).toBe("200");
  enterTimes("3");
  click("Super on #3");
  const { R, SR } = formStore.get().kits;
  expect(Number(R) + Number(SR)).toBe(470);
  expect(formStore.get().at.SR).toMatchObject({ level: "10", exp: "0" });
  click("Undo");
  expect(formStore.get().at.SR).toMatchObject({ level: "5", exp: "0" });
});

it("by plan records the kit to use now alone, up to the number it says", () => {
  const destinations = () => {
    act(() => { host.querySelector('[role="combobox"]')!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 })); });
    const options = [...document.querySelectorAll<HTMLElement>('[role="option"]:not([aria-disabled="true"])')];
    const names = options.map((o) => o.textContent);
    act(() => options[0].click());
    return names;
  };
  open({ at: at("8", "0"), kits: { R: "374", SR: "296", SSR: "283" } });
  expect(shown("use-now")).toBe("SSR Maintenance Kit ×\u00a010");
  expect(destinations()).toEqual(["Lv. 8 · 1000 EXP"]);
  enterTimes("2");
  expect(button("All normal").disabled).toBe(true);
  expect(button("Super on #1").disabled).toBe(true);
  enterTimes("1");
  click("All normal");
  expect(formStore.get().kits).toEqual({ R: "374", SR: "296", SSR: "273" });
  expect(formStore.get().at.SR).toMatchObject({ level: "8", exp: "1000" });
  expect(shown("use-now")).toBe("SR Maintenance Kit ×\u00a020");
  expect(destinations()).toEqual(["Lv. 8 · 1500 EXP", "Lv. 8 · 2000 EXP"]);
  click("Undo");
  expect(formStore.get().kits).toEqual({ R: "374", SR: "296", SSR: "283" });
  expect(shown("use-now")).toBe("SSR Maintenance Kit ×\u00a010");
});

it("a kit that always succeeds is used once, and can't be recorded as normal", () => {
  open({ at: at("14", "0"), kits: { R: "0", SR: "0", SSR: "100" } });
  const reached = () => host.querySelector('[role="combobox"]')!.textContent;
  expect(shown("use-now")).toBe("SSR Maintenance Kit ×\u00a010");
  expect(reached()).toBe("Lv. 15 · 0 EXP");
  expect(button("All normal").disabled).toBe(true);
  enterTimes("2");
  expect(button("Super on #1").disabled).toBe(true);
  enterTimes("1");
  click("Super on #1");
  expect(formStore.get().kits).toEqual({ R: "0", SR: "0", SSR: "90" });
  expect(formStore.get().at.SR).toMatchObject({ level: "15", exp: "0" });
  click("Undo");
  expect(formStore.get().kits.SSR).toBe("100");
  expect(formStore.get().at.SR).toMatchObject({ level: "14", exp: "0" });
  // the same when the player chooses it from a stock whose plan is another kit
  act(() => formStore.set({ ...DEFAULT_FORM, at: at("9", "0"), kits: { R: "424", SR: "436", SSR: "293" } }));
  expect(shown("use-now")).toBe("SR Maintenance Kit ×\u00a040");
  expect(button("All normal").disabled).toBe(false);
  act(() => host.querySelector<HTMLButtonElement>('[aria-label="Kit used"] button[value="SSR"]')!.click());
  expect(reached()).toBe("Lv. 10 · 0 EXP");
  expect(button("All normal").disabled).toBe(true);
  click("Super on #1");
  expect(formStore.get().kits).toEqual({ R: "424", SR: "436", SSR: "283" });
  expect(formStore.get().at.SR).toMatchObject({ level: "10", exp: "0" });
});

it("links the destination to the batch size and undoes all deductions", () => {
  open({ at: at("5", "0"), kits: { R: "300", SR: "200", SSR: "0" } });
  const select = host.querySelector<HTMLElement>('[role="combobox"]')!;
  act(() => { select.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 })); });
  const third = document.querySelector<HTMLElement>('[role="option"][data-value="3"]')!;
  act(() => third.click());
  expect(button("Super on #3").disabled).toBe(false);
  const destination = select.textContent;
  click("All normal");
  const { level, exp } = formStore.get().at.SR;
  expect(destination).toBe(`Lv. ${level} · ${exp} EXP`);
  click("Undo");
  expect(formStore.get().kits).toEqual({ R: "300", SR: "200", SSR: "0" });
});

it("shows the chart as marks or percentages, and remembers which", () => {
  open({ kits: { R: "300", SR: "70", SSR: "40" } });
  const cells = () => [...host.querySelectorAll("td[data-mark]")].map((c) => c.textContent!);
  expect(cells()).toHaveLength(45 * 3);
  const signs = [...host.querySelectorAll("td[data-mark]")];
  expect(signs.every((s) => s.querySelector("svg") && /: (Best|Good|OK|Avoid), \d+%$/.test(s.getAttribute("aria-label")!))).toBe(true);
  click("Percent");
  expect(cells().every((c) => /^\d+%$/.test(c))).toBe(true);
  expect(host.textContent).not.toContain("Efficiency, best kit = 100%");
  expect(localStorage.getItem("collection.view")).toBe("percent");
  const note = host.querySelector("details")!;
  expect(note.open).toBe(false);
  expect(note.querySelector("summary")!.textContent).toBe("What the percentages mean");
  click("Icons");
  expect(host.querySelector("details")).toBeNull();
});

it.each(["en", "ja", "ko", "zhs", "zht", "es"] as const)("in %s, shows a certain chance only when it is certain", (lang) => {
  langStore.set(lang);
  open({});
  const chance = (R: string, SR = "0", SSR = "0", level = "0") => {
    act(() => formStore.set({ ...DEFAULT_FORM, at: at(level, "0"), kits: { R, SR, SSR } }));
    return shown("chance");
  };
  expect(chance("20")).toBe("0%");
  expect(chance("30")).toBe("<1%");
  expect(chance("200", "200", "100", "5")).toBe(">99%");
  expect(chance("424", "436", "293", "5")).toBe("100%");
  expect(chance("250", "70", "40", "5")).toMatch(/\d\d ?%$/);
});

it("without a usable stock it still shows the chart, and nothing to record", () => {
  open({});
  expect(shown("use-now")).toBe("Enter your kits");
  expect(shown("chance")).toBe("—");
  expect(host.textContent).not.toContain("For R/SR/SSR 300/70/40");
  expect(button("All normal").disabled).toBe(true);
});

it("says what is wrong and keeps the last chart", () => {
  open({ at: at("16", "0"), kits: { R: "300", SR: "70", SSR: "40" } });
  expect(shown("use-now")).toBe("Check the input");
  expect(host.querySelectorAll('input[aria-invalid="true"]')).toHaveLength(1);
  expect(host.querySelectorAll("td[data-mark]")).toHaveLength(45 * 3);
});

it("describes current fields even before the planner has a valid request", () => {
  expect(collectionLine(DEFAULT_FORM)).toBe("[collection] SR item 0/0 -> 15, kits 0/0/0");
  expect(collectionLine({ ...DEFAULT_FORM, at: at("16", "1250"), kits: { R: "-1", SR: "2,000", SSR: "" } }))
    .toBe("[collection] SR item 16/1250 -> 15, kits ?/2000/0");
});

it("checks intake only on opening feedback and waits before showing unavailable", async () => {
  let complete!: (value: Response) => void;
  fetched.mockReturnValueOnce(new Promise<Response>((resolve) => { complete = resolve; }));
  open({});
  expect(fetched).not.toHaveBeenCalled();
  expect(host.querySelector('footer a[href*="ko-fi.com"]')).toBeNull();
  click("Report a problem");
  expect(fetched).toHaveBeenCalledOnce();
  expect(fetched.mock.calls[0][0]).toBe("/api/health");
  expect(document.querySelector('[role="dialog"] [role="progressbar"]')).toBeTruthy();
  expect(document.body.textContent).not.toContain("Feedback can't be sent right now.");
  await act(async () => { complete(Response.json({ intake: false })); });
  expect(document.body.textContent).toContain("Feedback can't be sent right now.");
});
