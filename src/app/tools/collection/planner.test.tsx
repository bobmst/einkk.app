// @vitest-environment jsdom
// The collection page in use: it asks the network for nothing, records and undoes results, and
// shows the same chart as marks or percentages.
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { work } from "@/lib/collection/plan";
import { DEFAULT_FORM, DEFAULT_REQUEST, formStore, viewStore, type Form } from "@/lib/collection/store";
import { langStore } from "@/lib/i18n";
import Providers from "../../providers";
import CollectionPlanner from "./planner";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLElement, unmount: () => void;
const fetched = vi.fn();

beforeEach(() => {
  localStorage.clear();
  langStore.set("en");
  viewStore.set("icons");
  window.fetch = fetched;
  fetched.mockClear();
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

it("records a result, uses 10 kits, and undoes it", () => {
  open({ at: at("7", "1200"), kits: { R: "300", SR: "70", SSR: "40" } });
  expect(shown("use-now")).toBe("SR Maintenance Kit ×\u00a010");
  expect(shown("count")).toBe("1.4");
  expect(host.querySelector('tr[aria-current="true"]')!.textContent).toContain("1000–2000");
  click("Normal");
  expect(formStore.get().kits.SR).toBe("60");
  expect(formStore.get().at.SR).toMatchObject({ level: "7", exp: "1700" });
  click("Super Success");
  expect(formStore.get().at.SR).toMatchObject({ level: "10", exp: "0" });
  click("Undo");
  click("Undo");
  expect(formStore.get().kits.SR).toBe("70");
  expect(button("Undo").disabled).toBe(true);
  expect(fetched).not.toHaveBeenCalled();
});

it("its own row agrees with what to use now, wherever in the row it is", () => {
  // the row as a whole leans to SR kits here; at 400 EXP the plan has moved on to R kits
  open({ item: "R", at: { ...DEFAULT_FORM.at, R: { level: "2", exp: "400", target: 15 } }, kits: { R: "200", SR: "30", SSR: "10" } });
  expect(shown("use-now")).toBe("R Maintenance Kit ×\u00a010");
  expect(host.querySelector('tr[aria-current="true"] td[data-top="true"]')!.className).toBe("R");
});

it("names every best kit, and records the one the player used", () => {
  open({ at: at("5", "0"), kits: { R: "300", SR: "200", SSR: "0" } });
  expect(shown("use-now")).toBe("R / SR Maintenance Kit ×\u00a010");
  expect(host.querySelectorAll('tr[aria-current="true"] td[data-top="true"]')).toHaveLength(2);
  const used = host.querySelector('[role="group"][aria-label="Kit used"]')!;
  act(() => used.querySelector<HTMLButtonElement>('button[value="SR"]')!.click());
  click("Normal");
  expect(formStore.get().kits).toMatchObject({ R: "300", SR: "190" });
});

it("shows the chart as marks or percentages, and remembers which", () => {
  open({ kits: { R: "300", SR: "70", SSR: "40" } });
  const cells = () => [...host.querySelectorAll("td[data-mark]")].map((c) => c.textContent!);
  expect(cells()).toHaveLength(45 * 3);
  const signs = [...host.querySelectorAll("td[data-mark]")];
  expect(signs.every((s) => s.querySelector("svg") && /: (Best|Good|OK|Avoid), \d+%$/.test(s.getAttribute("aria-label")!))).toBe(true);
  click("Percent");
  expect(cells().every((c) => /^\d+%$/.test(c))).toBe(true);
  expect(host.textContent).toContain("Efficiency, best kit = 100%");
  expect(localStorage.getItem("collection.view")).toBe("percent");
});

it("without a usable stock it still shows the chart, and nothing to record", () => {
  open({});
  expect(shown("use-now")).toBe("Enter your kits");
  expect(shown("chance")).toBe("—");
  expect(host.textContent).toContain("For R/SR/SSR 300/70/40");
  expect(button("Normal").disabled).toBe(true);
});

it("says what is wrong and keeps the last chart", () => {
  open({ at: at("16", "0"), kits: { R: "300", SR: "70", SSR: "40" } });
  expect(shown("use-now")).toBe("Check the input");
  expect(host.querySelectorAll('input[aria-invalid="true"]')).toHaveLength(1);
  expect(host.querySelectorAll("td[data-mark]")).toHaveLength(45 * 3);
});
