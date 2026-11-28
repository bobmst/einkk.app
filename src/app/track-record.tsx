"use client";
// The chosen server's track record from history.json: how far each season's
// forecast landed from the final border (green inside its range, red outside,
// grey where no range was posted), and the final line wherever we have it.
// From history.path_from_season on, a season is graded on every forecast shown
// during the raid: the chart shows its mean miss (blue) and the table the last
// forecast before the close (src/lib/grading.ts).
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import Typography from "@mui/material/Typography";
import { BarChart } from "@mui/x-charts/BarChart";
import { damage, serverName, type Lang, type Text } from "@/lib/i18n";
import { pathFrom, shown, signedPct } from "@/lib/grading";
import type { HistoryEntry, Server } from "@/lib/outbox";
import Measured from "./measured";

const HIT = "#009e73";                 // Okabe–Ito bluish green / vermillion: told apart under colour blindness
const MISS = "#d55e00";
const NONE = "#8a8f98";
const AVERAGE = "#0072b2";             // Okabe–Ito blue: the whole-path mean, unsigned

const signed = (v: number | null) => (v === null ? null : `${v > 0 ? "+" : ""}${v}%`);

export default function TrackRecord({ entries, server, lang, t, current, measuring = false, stated }: {
  entries: HistoryEntry[]; server: Server; lang: Lang; t: Text; current?: number; measuring?: boolean;
  stated?: number;                      // history.path_from_season
}) {
  // after the close, the running season's forecast stays off the page until this server's
  // measured 3% line is in (an estimate doesn't count): then it shows with its grading
  const mine = entries.filter((e) => e.server === server
    && !(measuring && e.season === current && !(e.final && !e.final.estimate)));
  if (mine.length === 0) return null;
  const graded = mine.filter((e) => shown(e).graded).sort((a, b) => a.season - b.season);
  const record = (e: HistoryEntry) => (shown(e).wholePath ? null : shown(e));
  const unranged = graded.some((e) => record(e)?.hit === null);
  const averaged = graded.some((e) => shown(e).wholePath);
  const from = pathFrom(entries, stated);
  const legacy = mine.some((e) => e.band?.method === "t_in_sample_legacy");

  return (
    <Card>
      <CardContent>
        <Typography variant="h2" sx={{ mb: 1 }}>
          {serverName(lang, server)} · {t.history}
        </Typography>
        {graded.length > 0 && (
          <Measured>{(width) => (
          <BarChart
            width={width}
            height={220}
            margin={{ left: 8, right: 8 }}
            xAxis={[{ scaleType: "band", data: graded.map((e) => e.season) }]}
            yAxis={[{ valueFormatter: (v: number) => `${v}%`, width: 40 }]}
            series={[
              { data: graded.map((e) => (record(e)?.hit === true ? record(e)!.error : null)), stack: "e",
                label: t.hit, color: HIT, valueFormatter: signed },
              { data: graded.map((e) => (record(e)?.hit === false ? record(e)!.error : null)), stack: "e",
                label: t.miss, color: MISS, valueFormatter: signed },
              ...(unranged ? [{ data: graded.map((e) => (record(e)?.hit === null ? record(e)!.error : null)),
                stack: "e", label: t.noRange, color: NONE, valueFormatter: signed }] : []),
              ...(averaged ? [{ data: graded.map((e) => shown(e).average), stack: "e", label: t.pathAverage,
                color: AVERAGE, valueFormatter: (v: number | null) => (v === null ? null : `${v.toFixed(2)}%`) }] : []),
            ]}
          />
          )}</Measured>
        )}
        <TableContainer sx={{ maxHeight: 360, mt: 1 }}>
          <Table size="small" stickyHeader>
            <TableHead>
              <TableRow>
                <TableCell>{t.seasonCol}</TableCell>
                <TableCell align="right">{t.histForecast}</TableCell>
                <TableCell align="right">{t.error}</TableCell>
                <TableCell align="right">{t.histFinal}</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {mine.map((e) => {
                const g = shown(e);
                return (
                <TableRow key={e.season} selected={measuring && e.season === current}>
                  <TableCell>{e.season}</TableCell>
                  <TableCell align="right">
                    {g.forecast !== undefined ? damage(lang, g.forecast) : "—"}
                    {g.graded && g.wholePath ? " ‡" : ""}
                    {e.band?.method === "t_in_sample_legacy" ? " †" : ""}
                  </TableCell>
                  <TableCell align="right" sx={{ color: !g.graded || g.hit === null ? "text.secondary" : g.hit ? HIT : MISS }}>
                    {g.graded
                      ? `${signedPct(g.error!)} ${g.hit === null ? "·" : g.hit ? "✓" : "✗"}`
                      : g.forecast === undefined ? "—" : current !== undefined && e.season < current ? t.noFinal : t.pending}
                    {g.average !== null && (
                      <Typography component="span" variant="note" sx={{ display: "block", color: AVERAGE }}>
                        {t.pathAverageOf(`${g.average.toFixed(2)}%`)}
                      </Typography>
                    )}
                  </TableCell>
                  <TableCell align="right">
                    {e.final ? `${e.final.estimate ? "≈ " : ""}${damage(lang, e.final.value)}` : "—"}
                  </TableCell>
                </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableContainer>
        <Typography variant="note" component="p" sx={{ mt: 1 }}>
          {t.histNote}
        </Typography>
        {from !== undefined && mine.some((e) => e.season >= from) && (
          <Typography variant="note" component="p">{t.pathNote(from)}</Typography>
        )}
        {mine.some((e) => e.final?.estimate) && (
          <Typography variant="note" component="p">{t.histEstimate}</Typography>
        )}
        {legacy && <Typography variant="note" component="p">{t.legacy}</Typography>}
        {mine.some((e) => e.grading?.hit === null) && (
          <Typography variant="note" component="p">· {t.noRange}</Typography>
        )}
      </CardContent>
    </Card>
  );
}
