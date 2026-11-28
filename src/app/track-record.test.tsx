// @vitest-environment jsdom
// #129: from history.path_from_season on, the track record shows the last forecast before the
// close and the raid's mean miss, says where the measure changes, and keeps the record before it.
import { afterEach, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import Providers from "./providers";
import TrackRecord from "./track-record";
import FinalsView from "./finals-view";
import { text } from "@/lib/i18n";
import type { Finals, HistoryEntry } from "@/lib/outbox";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const band = { lo: 290, hi: 310, level: 0.85, method: "conformal_walk_forward" as const };
const entries: HistoryEntry[] = [
  { season: 44, server: "gb", forecast: 300, band, grading: { error_pct: 0.5, hit: true },
    path: { error_pct: 2.3, hit_share: 0.8, level: 0.86, revisions: 240,
      last: { issued_at: "2026-12-09T19:40:00Z", forecast: 303, band: { lo: 296, hi: 310, level: 0.85 },
        error_pct: 1.48, hit: true } },
    final: { value: 298.5, source: "reports", n: 41 } },
  { season: 43, server: "gb", forecast: 270, band, grading: { error_pct: -0.4, hit: true },
    final: { value: 271, source: "reports", n: 30 } },
];
const finals: Finals = {
  issued_at: "2026-12-10T00:00:00Z", season: 44, settles_at: "2026-12-10T00:00:00Z", settled: true,
  servers: [{ server: "gb", players: 40, near_3: 5, line: { value: 298.5, confirmed: true } }],
};

let root: Root | null = null;
let host: HTMLElement | null = null;
function draw(node: React.ReactNode) {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ width: 600, height: 300 } as DOMRect);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(<Providers>{node}</Providers>));
  return host.textContent ?? "";
}
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  vi.restoreAllMocks();
});

const t = text("en");

it("shows the last forecast and the mean miss from the season the measure changes", () => {
  const page = draw(<TrackRecord entries={entries} server="gb" lang="en" t={t} current={45} stated={44} />);
  expect(page).toContain("+1.48% ✓");                 // the last forecast's miss, not the record's +0.50%
  expect(page).not.toContain("+0.50%");
  expect(page).toContain(t.pathAverageOf("2.30%"));
  expect(page).toContain("-0.40% ✓");                 // S43 keeps its record
  expect(page).toContain(t.pathNote(44));
});

it("says nothing about the change while every season shown is before it", () => {
  const page = draw(<TrackRecord entries={[entries[1]]} server="gb" lang="en" t={t} current={44} stated={44} />);
  expect(page).not.toContain(t.pathNote(44));
});

it("grades the settled season's final results on its last forecast and mean miss", () => {
  const page = draw(<FinalsView finals={finals} server="gb" lang="en" t={t} now={0} entry={entries[0]} />);
  expect(page).toContain("Our last forecast before the close");
  expect(page).toContain(t.finalsAverage("2.30%"));
  expect(page).toContain("+1.48%");
});
