// @vitest-environment jsdom
// The sidebar on a computer: closed until the player opens it, and remembered; the phone's top bar
// has the language and theme icons. jsdom draws no media query, so both sets are in the page here.
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { LANGS, langStore, text, type Lang } from "@/lib/i18n";
import { NAV_SCRIPT, navStore } from "@/lib/nav";
import Providers from "./providers";
import SiteHeader from "./site-header";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLElement, unmount: () => void;
const html = document.documentElement;

beforeEach(() => {
  localStorage.clear();
  delete html.dataset.nav;
});
afterEach(() => { unmount(); host.remove(); });

function open(lang: Lang = "en", page: "raid" | "collection" = "raid") {
  new Function(NAV_SCRIPT)();                              // what the layout runs before the first paint
  host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  unmount = () => act(() => root.unmount());
  act(() => root.render(<Providers><SiteHeader page={page} tagline="tagline" lang={lang} t={text(lang)} /></Providers>));
}
const sidebar = () => host.querySelector(".MuiDrawer-root")!;
const toggle = () => sidebar().querySelector<HTMLButtonElement>('[aria-label="Navigation"]')!;

it("is closed on the first visit, with nothing stored", () => {
  open();
  expect(navStore.get()).toBe(false);
  expect(toggle().getAttribute("aria-expanded")).toBe("false");
  expect([...sidebar().querySelectorAll("nav a")].map((a) => a.getAttribute("href"))).toEqual(["/", "/tools/collection"]);
  expect(localStorage.getItem("site.nav")).toBeNull();
});

it("remembers being open, and the next visit has it before the page draws", () => {
  open();
  act(() => toggle().click());
  expect(toggle().getAttribute("aria-expanded")).toBe("true");
  expect(html.dataset.nav).toBe("open");
  unmount();
  delete html.dataset.nav;
  open();
  expect(html.dataset.nav).toBe("open");
  expect(toggle().getAttribute("aria-expanded")).toBe("true");
  act(() => toggle().click());
  expect(localStorage.getItem("site.nav")).toBe("closed");
});

it("has language and theme in the top bar too, and both work", () => {
  langStore.set("en");
  open();
  const bar = host.querySelector("header")!;
  act(() => bar.querySelector<HTMLElement>('[aria-label="Language"]')!.click());
  const options = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
  expect(options).toHaveLength(LANGS.length);
  act(() => options.find((o) => o.lang === "es")!.click());
  expect(langStore.get()).toBe("es");
  act(() => bar.querySelector<HTMLElement>('[aria-label="Light / dark"]')!.click());
  expect(localStorage.getItem("mui-mode")).toMatch(/^(light|dark)$/);
});

it("names the tab in the player's language, the raid's title kept as it is", () => {
  open("zhs");
  expect(document.title).toBe("einkk.app — NIKKE Solo Raid border forecasts");
  unmount();
  open("es", "collection");
  expect(document.title).toBe("einkk.app — tagline");
});

it("has the same name in every language", () => {
  for (const lang of LANGS) expect(text(lang).siteName).toBe("einkk.app");
  open("ja");
  expect(sidebar().textContent).toContain("einkk.app");
});

it.each(["raid", "collection"] as const)("only offers support in the expanded %s sidebar", (page) => {
  open("en", page);
  const support = () => sidebar().querySelector('a[href="https://ko-fi.com/bobmst"]');
  expect(support()).toBeNull();
  act(() => toggle().click());
  expect(support()?.textContent).toBe("");
  expect(support()?.getAttribute("aria-label")).toBe(text("en").support);
  expect(support()?.querySelector("svg")).toBeTruthy();
  expect(support()?.getAttribute("target")).toBe("_blank");
  expect(support()?.getAttribute("rel")).toBe("noopener");
  act(() => toggle().click());
  expect(support()).toBeNull();
});
