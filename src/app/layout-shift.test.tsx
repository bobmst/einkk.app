// @vitest-environment jsdom
// #137: the page must not move once painted. While it loads it keeps the room the loaded page
// takes above the cards (the server tabs) and fills at least the screen, so nothing under the
// loading block is in view; the last visit's "updating" line floats over the page instead of
// sitting above the cards it would pull up when it goes. The real dashboard renders the state
// preview's fixtures (src/preview/states.ts), with /api/* answered in the page.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stateById } from "@/preview/states";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement | null = null;
let unmount: (() => void) | null = null;
const realFetch = window.fetch;

// A fresh copy of the page for each test: the snapshot is read once per page load
// (src/lib/snapshot.ts), so a test with one needs modules that haven't read it yet.
async function open(id: string, until: (page: HTMLElement) => boolean) {
  const state = stateById(id);
  if (!state) throw new Error(`no preview state ${id}`);
  const fixture = state.build(Date.now());
  vi.resetModules();
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { installFakeApi } = await import("@/preview/fake-api");
  const { saveSnapshot } = await import("@/lib/snapshot");
  const { langStore, serverStore } = await import("@/lib/i18n");
  const { default: Providers } = await import("./providers");
  const dashboard = await import("./dashboard");
  if (fixture.snapshot) saveSnapshot(fixture.snapshot.data, Date.now() - fixture.snapshot.ageMs);
  installFakeApi(fixture, "ok");
  langStore.set("en");
  serverStore.set(state.server);
  host = document.createElement("div");
  document.body.append(host);
  const r = createRoot(host);
  unmount = () => React.act(() => r.unmount());
  await React.act(async () => {
    r.render(React.createElement(Providers, null, React.createElement(dashboard.default)));
  });
  for (let i = 0; i < 60 && !until(host); i++) {
    await React.act(async () => { await new Promise((res) => setTimeout(res, 50)); });
  }
  return { page: host, LOADING_MIN_HEIGHT: dashboard.LOADING_MIN_HEIGHT, TABS_HEIGHT: dashboard.TABS_HEIGHT };
}

const byTest = (page: HTMLElement, id: string) => page.querySelector<HTMLElement>(`[data-testid="${id}"]`);

beforeEach(() => { localStorage.clear(); });
afterEach(() => {
  unmount?.();
  host?.remove();
  unmount = null;
  window.fetch = realFetch;
});

// Each test loads the whole page afresh, which can pass the default 5 s while the full suite runs.
describe("layout shift (#137)", { timeout: 60_000 }, () => {
  it("keeps the tabs' room and fills the screen while the first load runs", async () => {
    const { page, LOADING_MIN_HEIGHT, TABS_HEIGHT } = await open("first-load", () => true);
    const loading = byTest(page, "loading");
    expect(loading).not.toBeNull();
    expect(getComputedStyle(loading!).minHeight).toBe(LOADING_MIN_HEIGHT);
    const room = byTest(page, "tabs-room");
    expect(room).not.toBeNull();
    expect(getComputedStyle(room!).height).toBe(`${TABS_HEIGHT}px`);
    expect(page.querySelector('[role="tablist"]')).toBeNull();
  });

  it("puts the tabs where their room was once the data is in, as tall as the room", async () => {
    const { page, TABS_HEIGHT } = await open("live-day3", (p) => p.querySelector('[role="tablist"]') !== null);
    expect(byTest(page, "loading")).toBeNull();
    expect(byTest(page, "tabs-room")).toBeNull();
    const tabs = page.querySelector<HTMLElement>(".MuiTabs-root");
    expect(tabs).not.toBeNull();
    expect(getComputedStyle(tabs!).minHeight).toBe(`${TABS_HEIGHT}px`);   // MUI's own Tabs height
    expect(byTest(page, "visit-status")).toBeNull();
  });

  it("shows the last visit's data at once, with 'updating' over the page, not above the cards", async () => {
    const { page } = await open("returning-updating", (p) => byTest(p, "visit-status") !== null);
    const status = byTest(page, "visit-status");
    expect(status).not.toBeNull();
    expect(getComputedStyle(status!).position).toBe("fixed");
    expect(status!.querySelector('[role="status"]')).not.toBeNull();
    expect(page.querySelector('[role="tablist"]')).not.toBeNull();     // the snapshot's season
    expect(byTest(page, "loading")).toBeNull();
  });

  it("keeps 'can't reach the server' over the page too", async () => {
    const { page } = await open("returning-failed", (p) => byTest(p, "visit-status")?.querySelector('[role="alert"]') != null);
    const status = byTest(page, "visit-status");
    expect(status?.querySelector('[role="alert"]')).not.toBeNull();
    expect(getComputedStyle(status!).position).toBe("fixed");
  });
});
