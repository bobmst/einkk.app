"use client";
// One server's forecast: the 3% line with its nested ranges, the damage-by-rank
// curve shaded the same way, and where the player's own damage lands on it.
import { useDeferredValue, useEffect, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Chip from "@mui/material/Chip";
import InputAdornment from "@mui/material/InputAdornment";
import Stack from "@mui/material/Stack";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { alpha, useColorScheme, useTheme } from "@mui/material/styles";
import ArrowDownward from "@mui/icons-material/ArrowDownward";
import { ChartsReferenceLine } from "@mui/x-charts/ChartsReferenceLine";
import { useDrawingArea, useXScale, useYScale } from "@mui/x-charts/hooks";
import { LineChart, lineClasses } from "@mui/x-charts/LineChart";
import { damage, duration, serverName, type Lang, type Text } from "@/lib/i18n";
import { axisDamage, placement, rankPlacement, regroupField, scoreToTenthB } from "@/lib/numbers";
import type { Cell, Prediction, RankCell } from "@/lib/outbox";
import Measured from "./measured";
import Slice from "./slice";
import { bandsOf, chanceCell, chances, rankChance, ratios, tierFor, type Band } from "@/lib/slice";
import { plausible, recordCheck, reportPrefill, SETTLE_MS } from "@/lib/check-record";

const pctLabel = (level: number) => `${Math.round(level * 1000) / 10}%`;
function useDark() {
  const { mode, systemMode } = useColorScheme();
  return (mode === "system" ? systemMode : mode) === "dark";
}

/** Band i's fill, narrowest (0) darkest. Dark mode needs much more opacity for
 *  the steps to stay apart on a near-black card. */
function useShade() {
  const theme = useTheme();
  const dark = useDark();
  const steps = dark ? [0.9, 0.55, 0.28, 0.15] : [0.5, 0.3, 0.16, 0.1];
  return (i: number) => alpha(theme.palette.primary.main, steps[i] ?? steps[steps.length - 1]);
}

function rangeLabel(t: Text, level: number | null) {
  return level === null ? t.rangeUncertified : t.range(Math.round(level * 1000) / 10);
}

export function Forecast({ p, lang, t, now, ended = false, upcoming = false, report = false }: {
  p: Prediction; lang: Lang; t: Text; now: number; ended?: boolean; upcoming?: boolean; report?: boolean;
}) {
  return (
    <Card>
      <CardContent>
        <Typography variant="label">
          {serverName(lang, p.server)} · {t.forecastTitle}
        </Typography>
        <Typography sx={{ fontSize: { xs: "2.4rem", sm: "3rem" }, fontWeight: 700, lineHeight: 1.1 }}>
          {damage(lang, p.prediction)}
        </Typography>
        <Typography variant="note">
          {ended ? t.finalForecast : upcoming ? t.beforeRaid : t.raidDay(p.state.raid_day)} · {t.updated(duration(lang, now - Date.parse(p.issued_at)))}
        </Typography>
        {/* shadow_nowcast stays in the document for the engine's own review; the page shows no
            reference-only line (the user's decision of 2026-11-17) */}
        {/* in one column the report card is a few screens down; in two it sits right below */}
        {report && (
          <Button variant="contained" href="#report" endIcon={<ArrowDownward />} fullWidth
                  sx={{ mt: 1.5, minHeight: 44, display: { xs: "flex", lg: "none" } }}>
            {t.report}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

/** The player's own damage on the curve: a dot, with short dashed drops to
 *  both axes instead of lines across the whole chart. Off the curve (above its
 *  top tier or below its last) there is no point to mark: a level line instead,
 *  pinned to the chart's top or bottom edge with an arrow when the score lies
 *  beyond the axis, so a far-off score never squashes the curve. */
function YouMarker({ pct, value, label, color, onCurve }: {
  pct: number; value: number; label: string; color: string; onCurve: boolean;
}) {
  const x = useXScale<"log">();
  const y = useYScale<"linear">();
  const area = useDrawingArea();
  const cx = x(pct);
  const cy = y(value);
  if (cx === undefined || cy === undefined || Number.isNaN(cx) || Number.isNaN(cy)) return null;
  const bottom = area.top + area.height;
  if (!onCurve) {
    const right = area.left + area.width;
    const ly = Math.min(Math.max(cy, area.top), bottom);
    const arrow = cy < area.top ? " ↑" : cy > bottom ? " ↓" : "";
    return (
      <g pointerEvents="none">
        <line x1={area.left} x2={right} y1={ly} y2={ly} stroke={color} strokeDasharray="5 4" strokeWidth={1.5} />
        <text x={right - 4} y={ly < area.top + 16 ? ly + 14 : ly - 6} textAnchor="end" fill={color}
              fontSize={12} fontWeight={700}>{label}{arrow}</text>
      </g>
    );
  }
  return (
    <g pointerEvents="none">
      <line x1={cx} x2={cx} y1={cy} y2={bottom} stroke={color} strokeDasharray="3 3" />
      <line x1={area.left} x2={cx} y1={cy} y2={cy} stroke={color} strokeDasharray="3 3" />
      <circle cx={cx} cy={cy} r={5.5} fill={color} stroke="white" strokeWidth={1.5} />
      <text x={cx + 9} y={cy - 9} fill={color} fontSize={12} fontWeight={700}>{label}</text>
    </g>
  );
}

// `live`: the raid is live on a running clock, so a checked damage is recorded (#100) and the
// checker offers to report the player's rank
export function Distribution({ p, lang, t, live = false }: { p: Prediction; lang: Lang; t: Text; live?: boolean }) {
  const theme = useTheme();
  const shade = useShade();
  const dark = useDark();
  const [mine, setMine] = useState("");
  const typed = useDeferredValue(mine);                       // the charts catch up; typing never waits
  const [picked, setPicked] = useState<{ tier: number; score: number | null } | null>(null);
  const cells = [...(p.cells ?? [])].sort((a, b) => a.percentile - b.percentile);
  const value = scoreToTenthB(typed);
  // once the damage has stayed put for a moment, never per keystroke; fire and forget
  const recordable = live && value !== null && cells.length >= 2 && plausible(cells, value);
  useEffect(() => {
    if (!recordable || value === null) return;
    const timer = setTimeout(() => recordCheck({ season: p.season, server: p.server, damage: value }), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [recordable, value, p.season, p.server]);
  if (cells.length < 2) return null;

  const pcts = cells.map((c) => c.percentile);
  const bands = bandsOf(p);                                   // narrowest first
  const widest = bands[bands.length - 1];
  const at = (b: Band, side: "lo" | "hi") => cells.map((c) => (c.value * b[side]) / p.prediction);
  const fmt = (v: number | null) => (v === null ? "" : damage(lang, v));
  const hidden = () => null;                                  // kept out of the tooltip
  const where = value ? placement(cells, value) : null;
  const xs = ratios(p);
  const odds = value ? chances(xs, cells, value) : null;           // the chance it makes each tier
  // the slice opens on the tier still in question, until a tier is picked for that same score
  const tier = picked && picked.score === value ? picked.tier : tierFor(cells, value, xs);
  const pctText = (x: number) => (x >= 1 ? x.toFixed(1) : x.toFixed(2)).replace(/\.?0+$/, "");
  // the in-game rank forecasts (contract 0.10.0) join the tier table, by damage: their own axis,
  // their own ranges, never placed on the curve or the slice
  const ranks = [...(p.rank_cells ?? [])].sort((a, b) => a.rank - b.rank);
  const rankAt = value && ranks.length ? rankPlacement(ranks, value) : null;
  type Row = { tier: Cell; k: number } | { rank: RankCell };
  const rows: Row[] = [];
  let next = 0;
  cells.forEach((c, k) => {
    while (next < ranks.length && ranks[next].value >= c.value) rows.push({ rank: ranks[next++] });
    rows.push({ tier: c, k });
  });
  while (next < ranks.length) rows.push({ rank: ranks[next++] });

  // Tooltip rows, top to bottom: widest ↑ … narrowest ↑, the forecast, narrowest ↓ … widest ↓.
  const tips = [
    ...[...bands].reverse().map((b) => ({ id: `tip-hi-${b.level}`, data: at(b, "hi"), label: `${pctLabel(b.level)} ↑` })),
    { id: "mid", data: cells.map((c) => c.value), label: t.forecastLine },
    ...bands.map((b) => ({ id: `tip-lo-${b.level}`, data: at(b, "lo"), label: `${pctLabel(b.level)} ↓` })),
  ].map((s) => ({ ...s, showMark: false, valueFormatter: fmt,
                  color: s.id === "mid" ? theme.palette.primary.main : alpha(theme.palette.primary.main, 0.6) }));

  // Shading: stacked areas from the widest low edge up to the widest high edge,
  // each slice coloured by the band it belongs to.
  const edges: { data: number[]; band: number }[] = [];
  for (let i = bands.length - 1; i >= 1; i--) edges.push({ data: at(bands[i - 1], "lo"), band: i });
  edges.push({ data: at(bands[0], "hi"), band: 0 });
  for (let i = 1; i < bands.length; i++) edges.push({ data: at(bands[i], "hi"), band: i });
  const base = at(widest, "lo");
  const slices = edges.map((e, i) => ({
    id: `band-${i}`,
    data: e.data.map((v, k) => v - (i === 0 ? base : edges[i - 1].data)[k]),
    color: shade(e.band),
  }));
  const shading = [{ id: "band-base", data: base, color: "transparent" }, ...slices]
    .map((s) => ({ ...s, stack: "bands", area: true, showMark: false, valueFormatter: hidden }));
  // the transparent base would pull the axis down to 0: frame the curve instead
  const shown = [...base, ...at(widest, "hi")];              // the score never stretches the axis
  const yMin = Math.min(...shown) * 0.92;
  const yMax = Math.max(...shown) * 1.04;

  return (
    <Card>
      <CardContent>
        <Typography variant="h2" sx={{ mb: 1 }}>
          {serverName(lang, p.server)} · {t.distTitle}
        </Typography>
        <Box sx={{ mx: -1 }}>
          <Measured>{(width) => (
          <LineChart
            width={width}
            height={300}
            margin={{ left: 8, right: 16 }}
            xAxis={[{ data: pcts, scaleType: "log", label: t.topPct, tickInterval: pcts,
                      valueFormatter: (v: number) => `${v}%` }]}
            yAxis={[{ min: yMin, max: yMax, valueFormatter: (v: number) => axisDamage(lang, v), width: 48 }]}
            series={[...tips, ...shading]}
            hideLegend
            sx={{
              [`& .${lineClasses.line}[data-series^="band-"]`]: { display: "none" },
              [`& .${lineClasses.line}[data-series^="tip-"]`]: { strokeWidth: 1, strokeOpacity: 0.7 },
              [`& .${lineClasses.mark}[data-series-id^="band-"], & .${lineClasses.highlight}[data-series-id^="band-"]`]: { display: "none" },
            }}
          >
            {/* theme.vars, not theme.palette: with CSS variables the palette holds the
                light scheme's colours. The divider all but vanishes on the dark card. */}
            <ChartsReferenceLine x={3} lineStyle={{ stroke: dark ? (theme.vars ?? theme).palette.text.secondary : (theme.vars ?? theme).palette.divider,
                                                    strokeOpacity: dark ? 0.6 : 1, shapeRendering: "crispEdges" }} />
            {where && value && (
              <YouMarker pct={where.percentile} value={value} label={t.you} color={theme.palette.warning.main}
                         onCurve={where.kind === "at"} />
            )}
          </LineChart>
          )}</Measured>
        </Box>
        <Typography variant="note">
          {t.bandsLegend(bands.map((b) => pctLabel(b.level)).join(" / "))}
        </Typography>

        <Stack spacing={1} sx={{ mt: 2 }}>
          <Typography variant="subtitle2">{t.calcTitle}</Typography>
          <TextField
            size="small"
            value={mine}
            onChange={(e) => setMine(regroupField(e, mine))}
            placeholder={t.calcPlaceholder}
            slotProps={{ htmlInput: { inputMode: "numeric" },
                         input: { endAdornment: value ? (
                           <InputAdornment position="end">{damage(lang, value)}</InputAdornment>) : null } }}
          />
          {where && (
            <Box>
              <Chip color="warning" variant="outlined" label={
                where.kind === "at" ? t.calcResult(pctText(where.percentile))
                  : where.kind === "above" ? t.calcAbove(pctText(where.percentile))
                    : t.calcBelow(pctText(where.percentile))} />
            </Box>
          )}
          {rankAt && (
            <Box>
              <Chip color="warning" variant="outlined" label={
                rankAt.kind === "above" ? t.rankAbove(rankAt.rank)
                  : rankAt.kind === "between" ? t.rankBetween(rankAt.above, rankAt.below)
                    : t.rankBelow(rankAt.rank)} />
            </Box>
          )}
          {/* the report form below, with this damage and server filled in (Turnstile and all) */}
          {where && live && (
            <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: "center", flexWrap: "wrap" }}>
              <Typography variant="body2">{t.rankAsk}</Typography>
              <Button size="small" variant="outlined" href="#report" onClick={() => reportPrefill.set(mine)}>
                {t.rankAskButton}
              </Button>
            </Stack>
          )}
        </Stack>

        <Slice p={p} cells={cells} score={value} tier={tier} lang={lang} t={t}
               onTier={(x) => setPicked({ tier: x, score: value })} />

        {/* a fourth column on a phone: narrower padding, so each range stays on one line */}
        <Table size="small" sx={{ mt: 2, ...(odds && { "& .MuiTableCell-root": { px: { xs: 1, sm: 2 } } }) }}>
          <TableHead>
            <TableRow>
              <TableCell>{t.tier}</TableCell>
              <TableCell align="right">{t.damage}</TableCell>
              <TableCell align="right">{rangeLabel(t, widest.level)}</TableCell>
              {odds && <TableCell align="right">{t.tierChance}</TableCell>}
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map((row) => {
              if ("rank" in row) {
                const r = row.rank;
                const chance = value ? rankChance(r, value) : null;
                const ranged = r.lo !== undefined && r.hi !== undefined;
                return (
                  <TableRow key={`rank-${r.rank}`}>
                    <TableCell>#{r.rank}</TableCell>
                    <TableCell align="right">{damage(lang, r.value)}</TableCell>
                    <TableCell align="right" sx={{ color: "text.secondary", whiteSpace: odds ? "nowrap" : undefined }}>
                      {ranged ? `${damage(lang, r.lo!)} – ${damage(lang, r.hi!)}` : "–"}
                      {ranged && r.level !== undefined && r.level !== widest.level ? ` (${pctLabel(r.level)})` : ""}
                    </TableCell>
                    {odds && <TableCell align="right">{chance === null ? "" : chanceCell(chance)}</TableCell>}
                  </TableRow>
                );
              }
              const { tier: c, k } = row;
              return (
              <TableRow key={c.percentile} selected={c.percentile === tier} hover={!!odds}
                        onClick={odds ? () => setPicked({ tier: c.percentile, score: value }) : undefined}
                        sx={odds ? { cursor: "pointer" } : undefined}>
                <TableCell>{c.percentile}%</TableCell>
                <TableCell align="right" sx={{ fontWeight: c.percentile === tier ? 700 : 400 }}>
                  {c.extrapolated ? "~" : ""}{damage(lang, c.value)}
                </TableCell>
                <TableCell align="right" sx={{ color: "text.secondary", whiteSpace: odds ? "nowrap" : undefined }}>
                  {damage(lang, at(widest, "lo")[k])} – {damage(lang, at(widest, "hi")[k])}
                </TableCell>
                {odds && (
                  <TableCell align="right" sx={{ fontWeight: c.percentile === tier ? 700 : 400 }}>
                    {chanceCell(odds.get(c.percentile) ?? 0)}
                  </TableCell>
                )}
              </TableRow>
              );
            })}
          </TableBody>
        </Table>
        {cells.some((c) => c.extrapolated) && (
          <Typography variant="note">{t.estimated}</Typography>
        )}
        {ranks.length > 0 && <Typography variant="note">{t.rankNote}</Typography>}
      </CardContent>
    </Card>
  );
}
