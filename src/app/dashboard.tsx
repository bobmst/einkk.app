"use client";
// The live page. Everything is read in the browser from the outbox through
// /api/outbox (docs/ARCHITECTURE.md), so a new forecast needs no rebuild; it
// checks again when the engine can have published (src/lib/refresh.ts). Each
// player follows one server: its 3% line, its damage-by-rank curve and its track
// record.
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import AppBar from "@mui/material/AppBar";
import Box from "@mui/material/Box";
import CircularProgress from "@mui/material/CircularProgress";
import Container from "@mui/material/Container";
import IconButton from "@mui/material/IconButton";
import Link from "@mui/material/Link";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import Select from "@mui/material/Select";
import Skeleton from "@mui/material/Skeleton";
import Stack from "@mui/material/Stack";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import Toolbar from "@mui/material/Toolbar";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { useColorScheme } from "@mui/material/styles";
import ArrowDownward from "@mui/icons-material/ArrowDownward";
import DarkModeOutlined from "@mui/icons-material/DarkModeOutlined";
import LightModeOutlined from "@mui/icons-material/LightModeOutlined";
import TranslateOutlined from "@mui/icons-material/TranslateOutlined";
import {
  LANG_NAMES, LANGS, SERVER_ORDER, duration, langStore, serverName, serverStore, text, type Lang,
} from "@/lib/i18n";
import {
  finalWindowOpen, finalsKey, health, latest, outbox, predictionKey, previousFinalOpen, stateAt,
  surveyLink, type Finals, type Health, type History, type Prediction, type Predictions, type Season,
  type Server,
} from "@/lib/outbox";
import { freeze, frozenAt, now as clockNow, viewFrom, viewKey, type View } from "@/lib/clock";
import { saveSnapshot, snapshotStore, type Snapshot } from "@/lib/snapshot";
import { chooseMode } from "@/lib/theme-storage";
import { screenVersions, tooNew } from "@/lib/versions";
import Section from "./section";
import { RETRY_MS, nextDue, plan, type Kind, type Known } from "@/lib/refresh";
import FeedbackForm from "./feedback-form";
import FinalsView from "./finals-view";
import ReportForm from "./report-form";
import SeasonCard from "./season-card";
import { Distribution, Forecast } from "./server-view";
import TrackRecord from "./track-record";

// Every /api request runs the Worker, and the free plan allows 100k a day: when
// each document is checked again is src/lib/refresh.ts's (#86).
const HTML_LANG: Record<Lang, string> = { en: "en", ja: "ja", ko: "ko", zhs: "zh-Hans", zht: "zh-Hant", es: "es" };

interface Data {
  health: Health | null;
  season: Season | null;
  predictions: Predictions;
  history: History | null;
  finals?: Finals | null;               // once the raid has closed (solo_raid_predict #63)
  outdated?: boolean;                   // a document was too new for this page and set aside (#90)
}

// health (site mode, Turnstile key) doesn't change while the page is open: fetched once,
// and history.json too (it changes once a season). Everything else comes in one request,
// /api/now.json (worker/now.ts): season.json, every server's forecast, and from the close
// the finals, so following another server costs nothing (#86).
// A frame (src/lib/clock.ts) has no /api/now.json: its documents are read by key,
// season.json first, then the followed server's forecast.
async function load(server: Server, known: Health | null, view: View): Promise<Data> {
  const key = (k: string) => viewKey(view, k);
  if (!view.frame) {
    const [h, now, history] = await Promise.all([known ?? health(), latest(), outbox<History>(key("history.json"))]);
    if (!now) return { health: h, season: null, predictions: {}, history };
    // the Worker includes the finals by its clock; a page on a frozen time asks for them itself
    const ended = ["measuring", "closed"].includes(stateAt(now.season, clockNow()));
    const finals = now.finals !== undefined ? now.finals
      : ended ? await outbox<Finals>(key(finalsKey(now.season.season))) : undefined;   // undefined: not read
    return { health: h, season: now.season, predictions: now.predictions, history, finals };
  }
  const [h, season, history] = await Promise.all([
    known ?? health(), outbox<Season>(key("season.json")), outbox<History>(key("history.json")),
  ]);
  if (!season) return { health: h, season, predictions: {}, history };
  const ended = ["measuring", "closed"].includes(stateAt(season, clockNow()));
  const [prediction, finals] = await Promise.all([
    outbox<Prediction>(key(predictionKey(season.season, server))),
    ended ? outbox<Finals>(key(finalsKey(season.season))) : undefined,   // undefined: not read (src/lib/refresh.ts)
  ]);
  return { health: h, season, predictions: { [server]: prediction }, history, finals };
}

const REAL_VIEW: View = { frame: null, at: null };

/** The loading block's least height: the screen's, so nothing under it is in view (#137). */
export const LOADING_MIN_HEIGHT = "100vh";
/** MUI's Tabs height (MuiTabs minHeight), kept free in the header while loading (#137). */
export const TABS_HEIGHT = 48;

/**
 * The view the link asks for, once the site's mode is known; a frame also freezes the clock.
 * Throws (the refresh then retries) without a mode, or when a frame's frame.json can't be
 * read: never a frame's documents on a running clock, nor a frame link silently live.
 */
async function openView(h: Health | null): Promise<View> {
  if (!h) throw new Error("the site's mode is unknown");
  const view = viewFrom(h.mode, window.location.search);
  if (view.frame) {
    const frame = await outbox<{ at: string }>(`frames/${view.frame}/frame.json`);
    if (!frame || !Number.isFinite(Date.parse(frame.at))) throw new Error(`frame ${view.frame} has no frame.json`);
    freeze(Date.parse(frame.at));
  } else {
    freeze(view.at);
  }
  return view;
}

const ASKS = /[?&](frame|at)=/;
const linkAsks = () => ASKS.test(window.location.search);
const noSubscription = () => () => {};

function ThemeToggle({ label }: { label: string }) {
  const { mode, systemMode, setMode } = useColorScheme();
  if (!mode) return <Box sx={{ width: 40 }} />;           // not resolved before hydration
  const dark = (mode === "system" ? systemMode : mode) === "dark";
  return (
    <Tooltip title={label}>
      <IconButton onClick={() => {
        const next = dark ? "light" : "dark";
        chooseMode(next);                                 // the one write this tab makes (#62)
        setMode(next);
      }} aria-label={label}>
        {dark ? <LightModeOutlined /> : <DarkModeOutlined />}
      </IconButton>
    </Tooltip>
  );
}

export default function Dashboard() {
  const lang = useSyncExternalStore(langStore.subscribe, langStore.get, langStore.server);
  const picked = useSyncExternalStore(serverStore.subscribe, serverStore.get, serverStore.server);
  const server = picked ?? serverStore.fallback(lang);
  const [loaded, setLoaded] = useState<Data | null>(null);       // this visit's
  const [loadedAt, setLoadedAt] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  // until this visit's first load succeeds, the last visit's data, marked as updating
  const saved = useSyncExternalStore(snapshotStore.subscribe, snapshotStore.get, snapshotStore.server) as
    Snapshot<Data> | null;
  // a link asking for a frame or a time never shows the last visit's data: it may be live
  // data, or another frame's
  const asked = useSyncExternalStore(noSubscription, linkAsks, () => false);
  // a snapshot saved by another build is screened too (#90): a newer build's documents are
  // never drawn here, and an older page's "outdated" mark is not this page's
  const usable = useMemo(() => {
    if (asked || !saved) return null;
    return { ...saved, data: screenVersions(saved.data) as Data };   // sets "outdated" afresh
  }, [asked, saved]);
  const stale = !loaded && usable !== null;
  const data = loaded ?? usable?.data ?? null;
  const shownAt = loaded ? loadedAt : usable?.saved_at ?? null;
  const [now, setNow] = useState(() => clockNow());
  const [view, setView] = useState<View>({ frame: null, at: null });
  const followed = useRef(server);                    // the refresh reads it, without restarting
  const fetching = useRef(new Set<string>());
  const unsaved = useRef<{ data: Data; at: number } | null>(null);
  // what the page shows, as the refresh and the server switch both see it: each updates it
  // before it renders, so neither builds on a copy the other has moved past
  const held = useRef<Data | null>(null);
  const [switchFailed, setSwitchFailed] = useState<string | null>(null);   // that forecast's key
  const [feedbackOpen, setFeedbackOpen] = useState(false);                // the footer's dialog (#133)
  useEffect(() => {
    followed.current = server;
  }, [server]);

  useEffect(() => {
    let alive = true;
    let known: Health | null = null;
    let shown: View | null = null;                 // what the link asks for, once health is known
    const asks = linkAsks();
    const jitter = Math.random();                  // this tab's share of the checks' spread
    const fetched: Known["fetched"] = { season: 0, prediction: 0, finals: null };
    const retry: Partial<Record<Kind | "all", number>> = {};
    let timer: ReturnType<typeof setTimeout> | undefined;
    let busy = false;

    const show = (incoming: Data) => {
      // a document from a newer contract major than this page knows is never drawn (#90)
      const fresh = screenVersions(incoming) as Data;
      held.current = fresh;
      const at = Date.now();
      setLoaded(fresh);
      setLoadedAt(at);
      setFailed(false);
      // a frame or a frozen time is no visit to resume, nor is what an outdated page could read (#90)
      unsaved.current = asks || fresh.outdated ? null : { data: fresh, at };
    };
    const knownNow = (): Known => ({
      season: held.current?.season ?? null,
      issuedAt: held.current?.predictions[followed.current]?.issued_at ?? null,
      finals: held.current?.finals && held.current.finals.season === held.current.season?.season
        ? { settles_at: held.current.finals.settles_at, settled: held.current.finals.settled } : null,
      fetched,
    });
    // the earliest check due, retries included; null: nothing is due by time
    const nextCheck = (): number | null => {
      // Before the first load works, only its retry: never a zero that would spin. After a
      // failed check its document stays due by the plan, so a due time already past waits
      // for the retry instead of firing again at once.
      const retries = Object.values(retry).filter((t): t is number => t !== undefined);
      const planned = held.current ? nextDue(plan(knownNow(), Date.now(), jitter)) : null;
      const times = planned !== null && !(retries.length && planned <= Date.now()) ? [planned, ...retries] : retries;
      return times.length ? Math.min(...times) : null;
    };
    const schedule = () => {
      clearTimeout(timer);
      // a frozen clock shows one moment: nothing to check for
      if (!alive || busy || (held.current && frozenAt() !== null)) return;
      const at = nextCheck();
      if (at !== null) timer = setTimeout(() => !document.hidden && check(), Math.max(0, at - Date.now()));
    };

    // everything, in one round: on open, and when the season changes under the page
    const reload = async () => {
      // Only a link that asks for a frame or a time waits for the site's mode first; every
      // other open (production's always) loads in one round as before, health included.
      const v = shown || !asks ? shown ?? REAL_VIEW
        : await health().then(async (h) => {
          known = h;
          shown = await openView(h);
          if (alive) {
            setView(shown);
            setNow(clockNow());
          }
          return shown;
        });
      const fresh = await load(followed.current, known, v);
      if (!alive) return;
      known = fresh.health;
      fetched.season = fetched.prediction = Date.now();
      fetched.finals = fresh.finals === undefined ? null : Date.now();
      show(fresh);
    };

    // what is due: everything until the first load works, then the followed forecast,
    // season.json and the finals, each on its own time (src/lib/refresh.ts)
    const check = async () => {
      if (!alive || busy) return;
      busy = true;
      clearTimeout(timer);
      const now = Date.now();
      try {
        if (!held.current) {
          try {
            await reload();
            delete retry.all;
          } catch {
            retry.all = Date.now() + RETRY_MS;
            if (alive) setFailed(true);
          }
          return;
        }
        const due = plan(knownNow(), now, jitter);
        const isDue = (k: Kind) => (due[k] !== null && (due[k] as number) <= now) || (retry[k] ?? Infinity) <= now;
        // whichever is due, one request brings all three (src/lib/refresh.ts says when)
        if ((["season", "prediction", "finals"] as Kind[]).some(isDue)) {
          const finalsDue = isDue("finals");
          delete retry.season;
          delete retry.prediction;
          delete retry.finals;
          try {
            const fresh = await latest();
            const at = Date.now();
            fetched.season = fetched.prediction = at;
            // due by the page's clock, read whether or not the Worker's clock has put them in
            // yet: else a page clock ahead of the Worker's would find them due again at once
            if (finalsDue) fetched.finals = at;
            if (!alive) return;
            const page = held.current;
            if (!fresh || fresh.season.season !== page.season?.season) return void (await reload());
            let finals = page.finals;
            if (fresh.finals !== undefined) {
              finals = fresh.finals;
              fetched.finals = at;
            }
            show({ ...page, season: fresh.season, predictions: fresh.predictions, finals });
          } catch {
            retry.prediction = Date.now() + RETRY_MS;
          }
        }
      } finally {
        busy = false;
        schedule();
      }
    };

    // a hidden tab checks nothing; shown again, it catches up on whatever came due
    const onShow = () => {
      if (document.hidden || (held.current && frozenAt() !== null)) return;
      const at = nextCheck();
      if (at !== null && at <= Date.now()) void check();
    };
    void check();
    document.addEventListener("visibilitychange", onShow);
    const tick = setInterval(() => setNow(clockNow()), 30_000);
    return () => {
      alive = false;
      clearTimeout(timer);
      clearInterval(tick);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, []);

  // Kept for the next visit only once the page has rendered it: an effect runs after the
  // commit, so documents the page can't draw never become the snapshot the next visit opens with.
  useEffect(() => {
    if (!unsaved.current) return;
    saveSnapshot(unsaved.current.data, unsaved.current.at);
    unsaved.current = null;
  }, [loaded]);

  // a newly followed server's forecast: only a frame needs one (/api/now.json brings every server's)
  const seasonNumber = data?.season?.season;
  const missing = seasonNumber !== undefined && !(server in (data?.predictions ?? {}));
  useEffect(() => {
    if (!missing || seasonNumber === undefined || stale) return;   // a first load in flight brings it
    const key = predictionKey(seasonNumber, server);
    if (fetching.current.has(key)) return;
    fetching.current.add(key);
    outbox<Prediction>(viewKey(view, key)).then(
      (p) => {
        const prev = held.current;
        if (!prev || prev.season?.season !== seasonNumber) return;
        const newer = tooNew(p);                     // a frame's forecast from a newer contract (#90)
        held.current = { ...prev, predictions: { ...prev.predictions, [server]: newer ? null : p },
          ...(newer ? { outdated: true } : {}) };
        setLoaded(held.current);
      },
      () => setSwitchFailed(key),                 // shown in the forecast slot; the next refresh retries
    ).finally(() => fetching.current.delete(key));
  }, [missing, seasonNumber, server, stale, view]);

  useEffect(() => {
    document.documentElement.lang = HTML_LANG[lang];
  }, [lang]);

  const t = text(lang);
  // the document's state lags the open and close by up to a run: the clock decides it
  const published = data?.season;
  const stateNow = published ? stateAt(published, now) : null;
  const season = useMemo(() => (published && stateNow ? { ...published, state: stateNow } : null),
    [published, stateNow]);
  const prediction = data?.predictions[server];
  const ended = season?.state === "measuring" || season?.state === "closed";
  const reportOpen = season?.state === "live" && !finalWindowOpen(season, now);
  // the closing season's final results, still taken after the next season is published
  const previous = season ? previousFinalOpen(season, now) : null;

  const ownCard = !season ? null : finalWindowOpen(season, now) ? (
    <ReportForm key={`final-${season.season}`} final season={season}
                health={data?.health ?? null} server={server} onServer={serverStore.set}
                predictions={data?.predictions ?? {}}
                lang={lang} t={t} surveyUrl={surveyLink(season.survey, now)} />
  ) : (season.state === "live" || season.state === "upcoming") ? (
    <ReportForm key={`report-${season.season}`} season={season} health={data?.health ?? null}
                server={server} onServer={serverStore.set}
                lang={lang} t={t} predictions={data?.predictions ?? {}} />
  ) : null;
  const previousCard = previous && (
    <ReportForm key={`final-${previous.season}`} final
                season={{ season: previous.season, state: "measuring" }}
                health={data?.health ?? null} server={server} onServer={serverStore.set}
                lang={lang} t={t} surveyUrl={surveyLink(previous.survey, now)} />
  );

  // From lg (1200px) the page splits in two. While the raid is on: the season, the forecast
  // and the report card on the left, the distribution beside them. After the close, while
  // final results are taken: the season and its final lines on the left, the final-result
  // card beside them. Otherwise (no forecast in the raid, or no form after it) one column,
  // where an ended season gets a button near the top that jumps down to the form.
  const raidWide = Boolean(season && prediction && !ended);
  const finalWide = Boolean(ended && (ownCard || previousCard));
  const wide = raidWide || finalWide;
  const pageWidth = { md: 900, lg: wide ? 1240 : 900 };
  const one = finalWide ? `"season" "jump" "forecast" "report" "hist"` : `"season" "forecast" "dist" "report" "hist"`;
  const columns = raidWide ? "minmax(0, 5fr) minmax(0, 7fr)" : finalWide ? "minmax(0, 7fr) minmax(0, 5fr)" : "minmax(0, 1fr)";
  const areas = raidWide ? `"season dist" "forecast dist" "report dist" "hist hist"`
    : finalWide ? `"season report" "forecast report" "hist hist"` : one;
  const rows = raidWide ? "auto auto 1fr auto" : finalWide ? "auto 1fr auto" : "none";

  return (
    <>
      <AppBar position="sticky" color="inherit" elevation={0}
              sx={{ borderBottom: 1, borderColor: "divider", bgcolor: "background.paper" }}>
        <Toolbar sx={{ gap: 1 }}>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography variant="h6" component="h1" sx={{ fontWeight: 700, lineHeight: 1.2 }}>
              einkk.app
            </Typography>
            <Typography variant="note" component="p" noWrap>{t.tagline}</Typography>
          </Box>
          <TranslateOutlined fontSize="small" sx={{ color: "text.secondary" }} />
          <Select variant="standard" disableUnderline size="small" value={lang}
                  onChange={(e) => langStore.set(e.target.value as Lang)}
                  inputProps={{ "aria-label": t.language }}>
            {LANGS.map((l) => <MenuItem key={l} value={l}>{LANG_NAMES[l]}</MenuItem>)}
          </Select>
          <ThemeToggle label={t.theme} />
        </Toolbar>
        {season ? (
          <Container maxWidth={false} disableGutters sx={{ maxWidth: pageWidth }}>
            <Tabs value={server} onChange={(_, s) => serverStore.set(s)} aria-label={t.yourServer}
                  variant="scrollable" scrollButtons="auto" allowScrollButtonsMobile>
              {SERVER_ORDER.map((s) => <Tab key={s} value={s} label={serverName(lang, s)} />)}
            </Tabs>
          </Container>
        ) : !data && (
          // Their room until the first data (#137): tabs arriving with the data pushed the whole
          // page down. Not the tabs themselves: on a wide screen they move sideways with the
          // page's width, which only the data decides.
          <Box data-testid="tabs-room" sx={{ height: TABS_HEIGHT }} />
        )}
      </AppBar>

      {/* A new box once the data is in (#137): on a wide screen the raid's two columns widen the
          page, and the loading block's box would slide sideways instead of being replaced */}
      <Container key={data ? "page" : "loading"} maxWidth={false} sx={{ py: 3, maxWidth: pageWidth }}>
        <Stack spacing={2.5}>
          {data?.health?.mode === "rehearsal" && <Alert severity="warning">{t.rehearsal}</Alert>}
          {data?.outdated && (
            <Alert severity="warning" action={
              <Button color="inherit" size="small" onClick={() => window.location.reload()}>{t.reload}</Button>
            }>{t.pageOutdated}</Alert>
          )}
          {frozenAt() !== null && (
            <Alert severity="info">{t.frozen(new Date(frozenAt() as number).toLocaleString(HTML_LANG[lang]),
              view.frame)}</Alert>
          )}
          {/* Until the first data, a block at least as tall as the screen (#137): the links under
              it start below the fold, so the data replacing it moves nothing a player can see */}
          {!data && (
            <Box data-testid="loading" sx={{ minHeight: LOADING_MIN_HEIGHT }}>
              {failed ? <Alert severity="error">{t.loadFailed}</Alert> : (
                <Stack spacing={2}>
                  <Skeleton variant="rounded" height={240} />
                  <Skeleton variant="rounded" height={160} />
                </Stack>
              )}
            </Box>
          )}
          {data && !season && <Typography variant="mutedLarge">{t.nothing}</Typography>}

          {season && (
            <Box sx={{
              display: "grid", gap: 2.5, alignItems: "start",
              gridTemplateColumns: { xs: "minmax(0, 1fr)", lg: columns },
              gridTemplateAreas: { xs: one, lg: areas },
              gridTemplateRows: { lg: rows },
            }}>
              <Box sx={{ gridArea: "season" }}>
                <Section key={`season-${season.season}`} message={t.sectionFailed} reload={t.reload}><SeasonCard key={season.season} season={season} lang={lang} t={t} now={now} /></Section>
              </Box>

              {/* in one column the final-result card is below the season's lines: say it's there */}
              {finalWide && (
                <Box sx={{ gridArea: "jump", display: { xs: "block", lg: "none" } }}>
                  <Button variant="contained" href="#report" endIcon={<ArrowDownward />} fullWidth
                          sx={{ minHeight: 44 }}>
                    {t.reportFinal}
                  </Button>
                </Box>
              )}

              {/* after the close the forecast and its table would only invite players to report
                  their numbers back as final results: hidden until this season's own lines exist */}
              {ended && data?.finals?.season === season.season ? (
                <Box sx={{ gridArea: "forecast" }}>
                  <Section key={`finals-${server}`} message={t.sectionFailed} reload={t.reload}>
                    <FinalsView finals={data.finals} server={server} lang={lang} t={t} now={now}
                      entry={data.history?.entries.find((e) => e.season === season.season && e.server === server)} />
                  </Section>
                </Box>
              ) : prediction && ended ? (
                <Typography variant="muted" sx={{ gridArea: "forecast" }}>
                  {t.distAfterClose}
                </Typography>
              ) : prediction ? (
                <>
                  <Box sx={{ gridArea: "forecast" }}>
                    <Section key={`forecast-${server}`} message={t.sectionFailed} reload={t.reload}><Forecast p={prediction} lang={lang} t={t} now={now} report={reportOpen} ended={ended} upcoming={season.state === "upcoming"} /></Section>
                  </Box>
                  <Box sx={{ gridArea: "dist" }}>
                    <Section key={`dist-${server}`} message={t.sectionFailed} reload={t.reload}><Distribution p={prediction} lang={lang} t={t} live={reportOpen && frozenAt() === null} /></Section>
                  </Box>
                </>
              ) : prediction === undefined && switchFailed === predictionKey(season.season, server) ? (
                <Typography variant="body2" color="error" sx={{ gridArea: "forecast" }}>{t.loadFailed}</Typography>
              ) : prediction === undefined ? (
                <Skeleton variant="rounded" height={160} sx={{ gridArea: "forecast" }} />
              ) : season.state === "upcoming" ? null : (
                <Typography variant="mutedLarge" sx={{ gridArea: "forecast" }}>
                  {season.state === "live" ? t.noForecast : t.noForecastEnded}
                </Typography>
              )}

              {/* one card per season: in-raid reports up to the close, final results after it;
                  the season before keeps its final-result card until its own window ends. While
                  the raid is live its own card comes first, otherwise the open final window */}
              <Stack id="report" spacing={2.5} sx={{ gridArea: "report", scrollMarginTop: 128 }}>
                {/* not keyed by server: the forms follow the page's server and keep what was typed (#96) */}
                <Section key="report" message={t.sectionFailed} reload={t.reload}>
                  {season.state === "live" ? <>{ownCard}{previousCard}</> : <>{previousCard}{ownCard}</>}
                </Section>
              </Stack>

              {data?.history && (
                <Box sx={{ gridArea: "hist" }}>
                  <Section key={`hist-${server}`} message={t.sectionFailed} reload={t.reload}>
                    <TrackRecord entries={data.history.entries} server={server} lang={lang} t={t}
                      current={season.season} measuring={ended} stated={data.history.path_from_season} />
                  </Section>
                </Box>
              )}
            </Box>
          )}

          {data?.history && !season && <TrackRecord entries={data.history.entries} server={server} lang={lang} t={t} />}

          <Stack direction="row" spacing={2} useFlexGap
                 sx={{ justifyContent: "center", flexWrap: "wrap", rowGap: 0.5, pt: 2, pb: 1 }}>
            <Link href="https://enikk.app" target="_blank" rel="noopener" variant="note" sx={{ color: "text.secondary" }}>
              {t.bossArt}
            </Link>
            <Link href="https://ikken-border.jp/" target="_blank" rel="noopener" variant="note" sx={{ color: "text.secondary" }}>
              {t.ikkenLink}
            </Link>
            <Link href="https://soloraidhistory.vercel.app/" target="_blank" rel="noopener" variant="note" sx={{ color: "text.secondary" }}>
              {t.krFinalsLink}
            </Link>
            {/* the in-site feedback dialog (#133); GitHub is a small link inside it */}
            <Link component="button" type="button" onClick={() => setFeedbackOpen(true)} variant="note"
                  sx={{ color: "text.secondary", verticalAlign: "baseline" }}>
              {t.feedback}
            </Link>
          </Stack>
          <Typography variant="note" sx={{ textAlign: "center", pb: 2 }}>
            {t.notice}
          </Typography>
        </Stack>
      </Container>

      <FeedbackForm open={feedbackOpen} onClose={() => setFeedbackOpen(false)} health={data?.health ?? null} t={t}
                    details={{ season: season?.season ?? null, server, lang, revision: prediction?.revision ?? null,
                      state: season?.state ?? null }} />

      {/* The last visit's data on show: "updating", or that the server can't be reached. Over the
          page, not in it (#137): a line above the cards that went away with the live data moved
          every card up. */}
      {data && shownAt !== null && frozenAt() === null && (failed || stale) && (
        <Box data-testid="visit-status" sx={{
          position: "fixed", left: 16, right: 16, bottom: 16, zIndex: "snackbar",
          display: "flex", justifyContent: "center", pointerEvents: "none",
        }}>
          {failed ? (
            <Alert severity="warning" elevation={6} sx={{ pointerEvents: "auto", maxWidth: 600 }}>
              {t.staleData(duration(lang, now - shownAt))}
            </Alert>
          ) : (
            <Paper elevation={6} sx={{ pointerEvents: "auto", maxWidth: 600, px: 2, py: 1 }}>
              <Stack direction="row" spacing={1} role="status" sx={{ alignItems: "center", color: "text.secondary" }}>
                <CircularProgress size={14} color="inherit" sx={{ flexShrink: 0 }} />
                <Typography variant="body2">{t.updating(duration(lang, now - shownAt))}</Typography>
              </Stack>
            </Paper>
          )}
        </Box>
      )}
    </>
  );
}
