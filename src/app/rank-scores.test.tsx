// @vitest-environment jsdom
// #274 (engine): the predicted final score at in-game ranks, a table of its own under the tiers.
import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import Providers from "./providers";
import { RankScores } from "./server-view";
import { damage, text } from "@/lib/i18n";
import type { RankCell } from "@/lib/outbox";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLElement | null = null;

function draw(cells: RankCell[]) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(<Providers><RankScores cells={cells} lang="en" t={text("en")} /></Providers>));
  return host;
}
const rows = (el: HTMLElement) =>
  [...el.querySelectorAll("tbody tr")].map((r) => [...r.querySelectorAll("td")].map((c) => c.textContent));

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
});

describe("RankScores", () => {
  it("lists the ranks in order, each with its own range", () => {
    const el = draw([
      { rank: 200, value: 389.7, lo: 380.1, hi: 399.5, level: 0.8 },
      { rank: 50, value: 412.5, lo: 405.1, hi: 420.3, level: 0.8 },
    ]);
    expect(el.textContent).toContain(text("en").rankTitle);
    expect(el.querySelector("thead")?.textContent).toContain("80% range");
    expect(rows(el)).toEqual([
      ["#50", damage("en", 412.5), `${damage("en", 405.1)} – ${damage("en", 420.3)}`],
      ["#200", damage("en", 389.7), `${damage("en", 380.1)} – ${damage("en", 399.5)}`],
    ]);
  });

  it("shows a dash where a rank has no range", () => {
    const el = draw([{ rank: 50, value: 412.5, lo: 405.1, hi: 420.3, level: 0.8 }, { rank: 100, value: 401.2 }]);
    expect(rows(el)[1]).toEqual(["#100", damage("en", 401.2), "–"]);
  });

  it("drops the range column when no rank has one", () => {
    const el = draw([{ rank: 50, value: 412.5 }]);
    expect(el.querySelectorAll("thead th")).toHaveLength(2);
  });
});
