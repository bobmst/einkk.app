"use client";
// The kit chart: for every level and part of its EXP, how good each kit is there, the best at 100%.
// The same cells show as marks or as percentages; the choice stays in this browser. On a wide screen the three
// stages (0-4, 5-9, 10-14) are side by side, otherwise one shows at a time.
import { memo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import type { Theme } from "@mui/material/styles";
import {
  CELL_EXP, DEFAULT_KITS, MATERIALS, markOf, percents, type Cell, type Mark, type Request, type Scores,
} from "@/lib/collection/plan";
import { RULES } from "@/lib/collection/rules";
import { viewStore } from "@/lib/collection/store";
import type { CollectionText } from "@/lib/collection/text";
import Choice from "./choice";
import { kitColor } from "./kit-colors";

// drawn, not typed: fonts disagree on how big ◎ ○ △ × are, and some fill the ◎
const SHAPES: Record<Mark, ReactNode> = {
  best: (
    <g fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="10" cy="10" r="8.25" />
      <circle cx="10" cy="10" r="3.75" />
    </g>
  ),
  good: <circle cx="10" cy="10" r="6" fill="none" stroke="currentColor" strokeWidth="2" />,
  usable: <path d="M10 4 16.5 15.5h-13z" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" />,
  avoid: <path d="m5.5 5.5 9 9m0-9-9 9" fill="none" stroke="currentColor" strokeWidth="1.75" />,
};
const Sign = ({ mark }: { mark: Mark }) => (
  <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden style={{ verticalAlign: "middle" }}>{SHAPES[mark]}</svg>
);
const LEGEND: Mark[] = ["best", "good", "usable", "avoid"];
const STAGES = [0, 1, 2];
// One style for the whole table and plain cells in it: 675 styled cells took a slow phone over 100 ms.
const TABLE = [
  {
    width: "100%", tableLayout: "fixed", borderCollapse: "collapse", fontSize: 13, textAlign: "center",
    fontVariantNumeric: "tabular-nums",
    "& th, & td": { p: 0, height: 34, borderBottom: 1, borderColor: "divider" },
    "& th": { fontWeight: 700 },
    "& td": { color: "text.secondary" },
    "& tbody th": { borderRight: 1, borderColor: "divider" },
    '& tr[aria-current="true"]': {
      "& td": {
        fontWeight: 700,
        bgcolor: "color-mix(in srgb, var(--mui-palette-primary-main) 10%, var(--mui-palette-background-paper))",
      },
      "& td:first-of-type": { color: "text.primary", boxShadow: "inset 3px 0 var(--mui-palette-primary-main)" },
      '& td[data-top="true"]': { outline: "2px solid", outlineColor: "var(--mui-palette-primary-main)", outlineOffset: "-2px" },
      "&:focus-visible": { outline: "2px solid", outlineColor: "var(--mui-palette-primary-main)" },
    },
  },
  ...MATERIALS.map((m) => (theme: Theme) => ({ [`& .${m}`]: kitColor(m)(theme) })),
];
const WIDE = "@media (min-width: 1050px)";

export default memo(function KitChart({ cells, now, request, current, note, c }: {
  cells: Cell[];
  /** The scores at the item's exact EXP: its own row shows these, so it never disagrees with "use now". */
  now: Scores | null;
  request: Request;
  /** Whether the request is what the fields say now: only then is the item's own cell marked. */
  current: boolean;
  /** What the chart is for, when not the player's own stock: "sample", or a line to show. */
  note: string | null;
  c: CollectionText;
}) {
  const view = useSyncExternalStore(viewStore.subscribe, viewStore.get, viewStore.server);
  const { item, start, target } = request;
  const level = start.level < target ? start.level : null;
  const own = Math.floor((level ?? 0) / 5);
  const [picked, setPicked] = useState<{ stage: number; own: number } | null>(null);
  // a stage the player looked up stays until the item moves to another one
  const stage = picked && picked.own === own ? picked.stage : own;
  const here = useRef<HTMLTableRowElement>(null);
  const perLevel = RULES[item].exp_per_level / CELL_EXP[item];

  const find = () => {
    setPicked(null);
    requestAnimationFrame(() => {
      const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      here.current?.focus({ preventScroll: true });
      here.current?.scrollIntoView({ block: "center", behavior: calm ? "auto" : "smooth" });
    });
  };

  return (
    <Card sx={{ p: { xs: 2, md: 2.5 } }}>
      <Stack direction="row" spacing={1.5} sx={{ alignItems: "center", justifyContent: "space-between" }}>
        <Typography variant="h2">{c.table}</Typography>
        <Choice label={c.table} value={view} onChange={viewStore.set}
                options={[{ value: "icons", label: c.icons }, { value: "percent", label: c.percent }]} />
      </Stack>
      <Stack direction="row" spacing={1} sx={{ alignItems: "center", justifyContent: "space-between", minHeight: 44, my: 0.5 }}>
        <Box>
          <Typography variant="muted" component="div" sx={{ display: "flex", flexWrap: "wrap", columnGap: 1.5 }}>
            {view === "percent" ? c.efficiency : LEGEND.map((m) => (
              <span key={m}><Sign mark={m} /> {c.marks[m]}</span>
            ))}
          </Typography>
          {note !== null && (
            <Typography variant="note" component="p">
              {note === "sample" ? c.sample(MATERIALS.map((m) => DEFAULT_KITS[m]).join("/")) : note}
            </Typography>
          )}
        </Box>
        {current && level !== null && (
          <Button onClick={find} sx={{ minHeight: 44, flexShrink: 0, textTransform: "none" }}>{c.goTo(level)}</Button>
        )}
      </Stack>
      <Box sx={{ mb: 1, [WIDE]: { display: "none" } }}>
        <Choice full label={c.level} value={stage} onChange={(s) => setPicked({ stage: s, own })}
                options={STAGES.map((s) => ({ value: s, label: c.phase(`${s * 5}–${s * 5 + 4}`) }))} />
      </Box>

      <Box sx={{ [WIDE]: { display: "grid", gap: 1.5, gridTemplateColumns: "repeat(3, minmax(0, 1fr))" } }}>
        {STAGES.map((s) => (
          <Box key={s} sx={{ display: s === stage ? "block" : "none", [WIDE]: { display: "block" } }}>
            <Typography component="p" id={`stage-${s}`} variant="subtitle2" sx={{ display: "none", textAlign: "center", py: 1,
              bgcolor: "background.default", borderRadius: "8px 8px 0 0", [WIDE]: { display: "block" } }}>
              {c.phase(`${s * 5}–${s * 5 + 4}`)}
            </Typography>
            <Box component="table" aria-labelledby={`stage-${s}`} sx={TABLE}>
              <thead>
                <tr>
                  <th scope="col" aria-label={c.level} style={{ width: "14%" }}>{c.phaseHead}</th>
                  <th scope="col" aria-label={c.exp} style={{ width: "32%" }}>{c.expHead}</th>
                  {MATERIALS.map((m) => <th key={m} scope="col" className={m} style={{ width: "18%" }}>{m}</th>)}
                </tr>
              </thead>
              {Array.from({ length: 5 }, (_, i) => s * 5 + i).map((lv) => (
                <tbody key={lv}>
                  {Array.from({ length: perLevel }, (_, part) => {
                    const cell = cells[lv * perLevel + part] as Cell | undefined;      // none past the target
                    const from = part * CELL_EXP[item], to = from + CELL_EXP[item];
                    const mine = current && lv === level && start.exp >= from && start.exp < to;
                    const scores = mine && now ? now : cell?.scores;
                    const pct = scores && percents(scores);
                    return (
                      <tr key={part} ref={mine ? here : undefined} tabIndex={mine ? -1 : undefined}
                          aria-current={mine || undefined}>
                        {part === 0 && <th scope="rowgroup" rowSpan={perLevel}>{lv}</th>}
                        <td>{from}–{to}</td>
                        {MATERIALS.map((m) => {
                          const x = pct?.[m] ?? null;                 // null: past the target, or no such kits
                          if (x === null) return <td key={m}>—</td>;
                          const mark = markOf(x);
                          return (
                            <td key={m} aria-label={`${m}: ${c.marks[mark]}, ${x}%`} data-mark={mark}
                                data-top={x === 100} className={mark === "avoid" ? undefined : m}>
                              {view === "icons" ? <Sign mark={mark} /> : `${x}%`}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              ))}
            </Box>
          </Box>
        ))}
      </Box>
    </Card>
  );
});
