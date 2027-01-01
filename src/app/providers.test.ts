// The colours with a meaning (providers.tsx) are read as text: a percentage in the kit chart, an
// error in the track record. Each has at least 4.5:1, on a card and on the chart's highlighted row.
import { getContrastRatio, type CssVarsTheme } from "@mui/material/styles";
import { describe, expect, it } from "vitest";
import { theme } from "./providers";

/** The row's background in chart.tsx: 10% of the primary colour over the card's. */
function row(primary: string, paper: string) {
  const at = (hex: string, i: number) => parseInt(hex.length === 4 ? hex[i + 1].repeat(2) : hex.slice(1 + 2 * i, 3 + 2 * i), 16);
  return `rgb(${[0, 1, 2].map((i) => Math.round(at(primary, i) * 0.1 + at(paper, i) * 0.9)).join(", ")})`;
}

describe.each(["light", "dark"] as const)("%s", (scheme) => {
  const { primary, success, error, rating, background } = (theme as unknown as CssVarsTheme).colorSchemes[scheme]!.palette;
  it.each([["best", success.main], ["good", rating.good], ["usable", error.main], ["avoid", rating.none]])("%s: %s", (_, color) => {
    for (const under of [background.paper, row(primary.main, background.paper)]) {
      expect(getContrastRatio(color, under), under).toBeGreaterThanOrEqual(4.5);
    }
  });
});
