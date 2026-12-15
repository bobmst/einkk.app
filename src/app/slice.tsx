"use client";
// A slice through the damage-by-rank chart at one tier: where that tier's final
// line may land (a curve from the forecast's past misses both ways round, with the
// forecast and the engine's band for that tier marked), and, with the player's score
// entered, the chance it makes that tier.
import Box from "@mui/material/Box";
import Chip from "@mui/material/Chip";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { alpha, useColorScheme, useTheme } from "@mui/material/styles";
import { ChartsReferenceLine } from "@mui/x-charts/ChartsReferenceLine";
import { LineChart } from "@mui/x-charts/LineChart";
import Measured from "./measured";
import { damage, type Lang, type Text } from "@/lib/i18n";
import type { Prediction } from "@/lib/outbox";
import { cdf, chanceText, density, quantile, tierLabel, type Tier } from "@/lib/slice";

export default function Slice({ p, tiers, score, tier, onTier, lang, t }: {
  p: Prediction; tiers: Tier[]; score: number | null; tier: string; onTier: (tier: string) => void;
  lang: Lang; t: Text;
}) {
  const theme = useTheme();
  const { mode, systemMode } = useColorScheme();
  const dark = (mode === "system" ? systemMode : mode) === "dark";
  const range = { stroke: (theme.vars ?? theme).palette.text.secondary, strokeDasharray: "4 3",
                  strokeOpacity: dark ? 0.75 : 1, shapeRendering: "crispEdges" as const };
  const cell = tiers.find((x) => x.key === tier) ?? tiers[0];
  // The range is the tier's own, the same numbers and level as the tier table's range column
  // (#92): the engine's widest band scaled to a % tier, a rank's own range (contract 0.10.0).
  // The curve only draws the shape and gives the chance; the solid line marks the tier's
  // forecast damage, the same value as the table's damage column.
  const { xs, lo, hi, level } = cell;

  // the axis covers the curve and the band, so both dashed lines always show
  const from = Math.min(quantile(xs, 0.002), lo / cell.value);
  const to = Math.max(quantile(xs, 0.998), hi / cell.value);
  const grid = Array.from({ length: 81 }, (_, i) => from + ((to - from) * i) / 80);
  const ys = density(xs, grid);
  const values = grid.map((r) => cell.value * r);
  const chance = score ? cdf(xs, score / cell.value) : null;    // the line ends at or below the score
  const scoreOnAxis = score && score >= values[0] && score <= values[values.length - 1];
  const warn = theme.palette.warning.main;

  return (
    <Box sx={{ mt: 2 }}>
      <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap", alignItems: "center", mb: 1 }}>
        <Typography variant="subtitle2" sx={{ mr: 0.5 }}>{t.sliceTitle(cell.id)}</Typography>
        {tiers.map((x) => (
          <Chip key={x.key} size="small" label={tierLabel(x.id)} clickable
                color={x.key === cell.key ? "primary" : "default"}
                variant={x.key === cell.key ? "filled" : "outlined"}
                onClick={() => onTier(x.key)} />
        ))}
      </Stack>
      <Box sx={{ mx: -1 }}>
        <Measured>{(width) => (
        <LineChart
          width={width}
          height={150}
          margin={{ left: 8, right: 16, top: 8, bottom: 4 }}
          xAxis={[{ data: values, scaleType: "linear", min: values[0], max: values[values.length - 1],
                    valueFormatter: (v: number) => damage(lang, v), tickNumber: 4, tickLabelMinGap: 12 }]}
          yAxis={[{ position: "none", min: 0 }]}
          series={[{ data: ys, area: true, showMark: false, color: alpha(theme.palette.primary.main, 0.35),
                     valueFormatter: () => null }]}
          hideLegend
          slotProps={{ tooltip: { trigger: "none" } }}
        >
          {/* snapped to whole pixels: at fractional positions one dashed line came out
              crisp and the other smeared paler, though both are the same colour */}
          <ChartsReferenceLine x={lo} lineStyle={range} />
          <ChartsReferenceLine x={hi} lineStyle={range} />
          {/* theme.vars follows the colour scheme; theme.palette is the light one.
              Solid white is harsh on the dark card, so the line is softened there. */}
          <ChartsReferenceLine x={cell.value} lineStyle={{ stroke: (theme.vars ?? theme).palette.text.primary,
                                                         strokeOpacity: dark ? 0.65 : 1 }} />
          {scoreOnAxis && (
            <ChartsReferenceLine x={score} label={t.you} labelAlign="start"
                                 lineStyle={{ stroke: warn, strokeWidth: 2 }}
                                 labelStyle={{ fill: warn, fontWeight: 700, fontSize: 12 }} />
          )}
        </LineChart>
        )}</Measured>
      </Box>
      <Typography variant="body2">
        {t.sliceLine(cell.id, damage(lang, cell.value), Math.round(level * 1000) / 10,
                     damage(lang, lo), damage(lang, hi))}
      </Typography>
      {chance !== null && (
        <Typography variant="body1" sx={{ mt: 0.5, fontWeight: 700, color: "warning.main" }}>
          {t.chance(cell.id, chanceText(chance))}
        </Typography>
      )}
      {p.state.known_days < 3 && (
        <Typography variant="note" component="p">{t.earlyNote}</Typography>
      )}
    </Box>
  );
}
