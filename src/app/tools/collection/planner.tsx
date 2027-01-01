"use client";
// The collection upgrade page (/tools/collection): which kit to use now, what the stock is good for,
// controls to record a run, and the kit chart. All of it is worked out here in the browser
// (src/lib/collection). Only the optional feedback dialog contacts the Worker.
import { useId, useMemo, useState, useSyncExternalStore } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import Container from "@mui/material/Container";
import Link from "@mui/material/Link";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import SvgIcon from "@mui/material/SvgIcon";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import Undo from "@mui/icons-material/Undo";
import { MATERIALS, kitsNow, recordRun, runOf, type Material, type Request } from "@/lib/collection/plan";
import { ITEMS, MAX_LEVEL, TARGETS } from "@/lib/collection/rules";
import { MAX_KITS, formStore, maxExp, read, whole, type Field, type Form } from "@/lib/collection/store";
import { collectionText } from "@/lib/collection/text";
import { useWork, type Answer } from "@/lib/collection/use-work";
import { LOCALES, langStore, serverStore, text, type Lang, type Text } from "@/lib/i18n";
import { health, type Health } from "@/lib/outbox";
import FeedbackForm, { FeedbackLink, type PageDetails } from "../../feedback-form";
import SiteHeader from "../../site-header";
import KitChart from "./chart";
import Choice from "./choice";

const CREDIT = { name: "SHIKI1255", href: "https://shiki1255.github.io/nikke-sr-collection-planner/en/" };
const UNDO_STEPS = 100;
const cardPad = { px: 2, py: { xs: 1.5, sm: 2 } };
const threeColumns = "@container (min-width: 1020px)";

// Rarity belongs to the recommended kit alone. The chart still uses performance colours.
const KIT_INK = {
  R: { light: "#0879bf", dark: "#55bcff" },
  SR: { light: "#8b3ac4", dark: "#d18aff" },
  SSR: { light: "#b45500", dark: "#ffaf38" },
};

function KitIcon({ kit }: { kit: Material | null }) {
  const ink = kit && KIT_INK[kit];
  return (
    <SvgIcon viewBox="0 0 32 32" sx={(theme) => ({
      fontSize: 32,
      color: ink ? ink.light : "text.secondary",
      ...theme.applyStyles("dark", { color: ink ? ink.dark : "text.secondary" }),
    })}>
      <g stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" fill="none">
        {/* Open lid, tray and front lip of the case. */}
        <path d="M3 17V7.5Q3 6 4.5 5.7l17-3.4Q23 2 23 3.5V13Z" fill="currentColor" fillOpacity=".22" />
        <path d="m3 17 7 8 19-4-6-8M3 17v5l7 8 19-4v-5M10 25v5" fill="currentColor" fillOpacity=".12" />
        <path d="m9 18.5 2.5 3m3-4.1 2.5 3m3-4.1 2.5 3" strokeWidth="2.4" />
        <path d="m17 26 5-1" />
      </g>
    </SvgIcon>
  );
}

// Show what was entered, even before the solver has an answer. Never copy arbitrary input into feedback.
export function collectionLine(form: Form): string {
  const { item, kits } = form;
  const { level, exp, target } = form.at[item];
  const number = (value: string) => whole(value) ?? "?";
  return `[collection] ${item} item ${number(level)}/${number(exp)} -> ${target}, kits ${MATERIALS.map((m) => number(kits[m])).join("/")}`;
}

function CollectionFooter({ form, lang, t, methods }: { form: Form; lang: Lang; t: Text; methods: string }) {
  const [dialog, setDialog] = useState<{ details: PageDetails; health?: Health | null } | null>(null);
  const open = () => {
    const details = {
      collectionLine: collectionLine(form), lang, server: serverStore.get() ?? serverStore.fallback(lang),
      season: null, revision: null, state: null,
    };
    setDialog({ details });
    // A close or a second open supersedes this request.
    void health().then((result) => setDialog((current) => current?.details === details ? { details, health: result } : current));
  };

  return (
    <Stack component="footer" direction="row" spacing={2} useFlexGap
           sx={{ flexWrap: "wrap", justifyContent: "center", rowGap: 0.5, pt: 1, pb: 2 }}>
      <Typography variant="note" component="p">
        {methods}{" "}
        <Link href={CREDIT.href} target="_blank" rel="noopener" color="inherit">{CREDIT.name}</Link>
      </Typography>
      <FeedbackLink t={t} onOpen={open} />
      {dialog && <FeedbackForm open onClose={() => setDialog(null)} health={dialog.health} details={dialog.details} t={t} />}
    </Stack>
  );
}

function NumberField({ label, value, error, disabled, placeholder, onChange }: {
  label: string; value: string; error: string | null; disabled?: boolean; placeholder?: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography component="label" htmlFor={id} variant="muted"
                  sx={{ display: "block", mb: 0.5 }}>
        {label}
      </Typography>
      <TextField id={id} size="small" fullWidth value={value} error={error !== null} helperText={error}
                 disabled={disabled} placeholder={placeholder} autoComplete="off"
                 onChange={(e) => onChange(e.target.value)} onFocus={(e) => e.target.select()}
                 slotProps={{
                   htmlInput: { inputMode: "numeric", maxLength: 12 },
                   input: { sx: { fontSize: 16, minHeight: 44 } },
                   formHelperText: { sx: { mx: 0 } },
                 }} />
    </Box>
  );
}

/** `first`: the answer for the empty form, worked out when the page is built (page.tsx). `initialTimes`: for the preview. */
export default function CollectionPlanner({ first, initialTimes = 1 }: { first: Answer; initialTimes?: number }) {
  const lang = useSyncExternalStore(langStore.subscribe, langStore.get, langStore.server);
  const form = useSyncExternalStore(formStore.subscribe, formStore.get, formStore.server);
  const [past, setPast] = useState<Form[]>([]);          // the forms before each recorded result
  const [only, setOnly] = useState<Material | "auto">("auto");
  const [times, setTimes] = useState(String(initialTimes));
  const resetRun = () => { setOnly("auto"); setTimes("1"); };
  const [said, setSaid] = useState("");                  // for screen readers, after recording
  const t = text(lang), c = collectionText(lang);
  const n = (x: number, digits = 0) => x.toLocaleString(LOCALES[lang], { maximumFractionDigits: digits, minimumFractionDigits: digits });

  const { request, wrong } = useMemo(() => read(form), [form]);
  // while a field is wrong the chart stays on the last input that wasn't
  const [valid, setValid] = useState<Request>(first.request);
  if (request && request !== valid) setValid(request);
  // the numbers follow the fields by a moment on a slow phone: `shown` is the input they are for
  const { request: shown, work: { plan, table } } = useWork(request ?? valid, first);

  const at = form.at[form.item];
  const edit = (next: Form) => {
    resetRun();
    setPast([]);
    setSaid("");
    formStore.set(next);
  };
  const setAt = (change: Partial<typeof at>) =>
    edit({ ...form, at: { ...form.at, [form.item]: { ...at, ...change } } });
  const error = (field: Field, message: string) => (wrong?.has(field) ? message : null);

  const ok = request !== null && plan.state === "ok";
  const steps = useMemo(() => only === "auto" ? plan.run : runOf(shown, only), [only, plan, shown]);
  const attempts = whole(times) ?? 0;
  const ready = ok && request === shown;
  const validRun = ready && attempts > 0 && attempts <= steps.length;
  const anyKits = MATERIALS.some((m) => shown.kits[m] > 0);
  const headline = !request ? c.invalid
    : plan.state === "done" ? c.done
    : plan.state === "no-kits" ? (anyKits ? c.needTen : c.noKits) : null;

  const save = (result: "normal" | "super") => {
    if (!validRun) return;
    const next = recordRun(request, steps, attempts, result);
    if (!next) return;
    setPast([...past.slice(1 - UNDO_STEPS), form]);
    resetRun();
    setSaid(`${c.phase(next.start.level)} · ${next.start.exp} ${c.expHead}`);
    formStore.set({
      ...form,
      at: { ...form.at, [form.item]: { ...at, level: String(next.start.level), exp: String(next.start.exp) } },
      kits: { R: String(next.kits.R), SR: String(next.kits.SR), SSR: String(next.kits.SSR) },
    });
  };
  const undo = () => {
    const last = past.at(-1);
    if (!last) return;
    setPast(past.slice(0, -1));
    resetRun();
    setSaid(c.undo);
    formStore.set(last);
  };

  // nothing entered yet is no answer; kits that are too few for one upgrade are a real 0
  const numbers = request && (plan.state !== "no-kits" || anyKits) ? plan : null;
  const pct = numbers && Math.round(numbers.chance * 100);
  // 0% and 100% are for what is certain: an estimate never says them
  const chance = pct === null ? "—" : pct > 0 && pct < 100 ? c.about(pct) : numbers?.certain ? `${pct}%` : pct ? ">99%" : "<1%";

  return (
    <>
      <SiteHeader page="collection" tagline={c.title} lang={lang} t={t} />
      <Container maxWidth={false} sx={{ pt: { xs: 1, md: 0 }, pb: 2, maxWidth: 1240, containerType: "inline-size" }}>
        <Stack spacing={{ xs: 1, sm: 1.5, md: 2 }}>
          <Box sx={{ display: "grid", gap: { xs: 1, sm: 1.5, md: 2 }, gridTemplateColumns: "minmax(0, 1fr)",
                     "@container (min-width: 680px)": { gridTemplateColumns: "repeat(2, minmax(0, 1fr))" },
                     [threeColumns]: { gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1.08fr)" } }}>
            <Card sx={cardPad}>
              <Stack spacing={{ xs: 1, sm: 1.25 }}>
                <Stack direction="row" spacing={1.5} sx={{ alignItems: "center", justifyContent: "space-between" }}>
                  <Typography variant="h2">{c.item}</Typography>
                  <Choice label={c.item} value={form.item} options={ITEMS.map((i) => ({ value: i, label: i }))}
                          onChange={(item) => edit({ ...form, item })} />
                </Stack>
                <Box sx={{ display: "grid", gap: 1.5, gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
                  <NumberField label={c.level} value={at.level} onChange={(level) => setAt({ level })}
                               error={error("level", c.range(0, String(MAX_LEVEL)))} />
                  <NumberField label={c.exp} value={at.exp} onChange={(exp) => setAt({ exp })}
                               error={error("exp", c.steps(n(maxExp(form.item))))} />
                </Box>
                <Stack direction="row" spacing={1.5} sx={{ alignItems: "center", justifyContent: "space-between" }}>
                  <Typography variant="body2">{c.target}</Typography>
                  <Choice label={c.target} value={at.target} options={TARGETS.map((x) => ({ value: x, label: x }))}
                          onChange={(target) => setAt({ target })} />
                </Stack>
                <Typography variant="subtitle2" component="h3" sx={{ pt: 1, borderTop: 1, borderColor: "divider" }}>{c.kits}</Typography>
                <Box sx={{ display: "grid", gap: 1.5, gridTemplateColumns: "repeat(3, minmax(0, 1fr))" }}>
                  {MATERIALS.map((m) => (
                    <NumberField key={m} label={m} value={form.kits[m]} placeholder="0"
                                 error={error(m, c.range(0, n(MAX_KITS)))}
                                 onChange={(value) => edit({ ...form, kits: { ...form.kits, [m]: value } })} />
                  ))}
                </Box>
              </Stack>
            </Card>

            <Card sx={cardPad}>
              <Stack spacing={{ xs: 1, sm: 1.75 }} sx={{ height: "100%", justifyContent: "space-between" }}>
                <Box>
                  <Stack direction="row" sx={{ alignItems: "center", justifyContent: "space-between", minHeight: { xs: 24, sm: 44 } }}>
                    <Typography variant="h2">{c.now}</Typography>
                    {request && plan.state !== "done" && (
                      <Typography variant="muted" sx={{ whiteSpace: "nowrap" }}>{c.phase(`${shown.start.level} → ${shown.target}`)}</Typography>
                    )}
                  </Stack>
                  <Stack direction="row" spacing={1.25} sx={{ alignItems: "center", mt: 1, py: { xs: 1, sm: 1.75 }, px: 1.5, borderRadius: 1,
                    bgcolor: "color-mix(in srgb, var(--mui-palette-primary-main) 8%, var(--mui-palette-background-paper))" }}>
                    <KitIcon kit={headline ? null : plan.kit} />
                    <Typography variant="h1" component="p" data-testid="use-now"
                                sx={{ fontSize: headline ? 20 : { xs: 20, sm: 24 }, lineHeight: 1.3 }}>
                      {headline ?? (plan.kit && c.use(plan.kit, n(kitsNow(plan.run))))}
                    </Typography>
                  </Stack>
                </Box>
                <Box sx={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
                  {[
                    [c.count(at.target), ok ? c.items(n(plan.count, 1)) : numbers && plan.state === "no-kits" ? c.items(n(0)) : "—"],
                    [c.chance, chance],
                  ].map(([label, value], i) => (
                    <Stack key={i} sx={{ justifyContent: "space-between",
                      ...(i ? { pl: { xs: 2, md: 3 }, borderLeft: 1, borderColor: "divider" } : { pr: 1.5 }) }}>
                      <Typography variant="muted">{label}</Typography>
                      <Typography variant="h1" component="p" data-testid={i ? "chance" : "count"}>{value}</Typography>
                    </Stack>
                  ))}
                </Box>
                <Box sx={{ borderTop: 1, borderColor: "divider", pt: { xs: 1, sm: 1.5 }, display: { xs: "flex", sm: "block" },
                           alignItems: "center", flexWrap: "wrap", columnGap: 2 }}>
                  <Typography variant="muted">{c.usage(at.target)}</Typography>
                  <Stack direction="row" sx={{ mt: { sm: 0.75 }, flexGrow: 1, gap: 1.5, justifyContent: "space-between" }}>
                    {MATERIALS.map((m) => (
                      <Typography key={m} variant="body1" sx={{ whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>
                        <Typography component="span" variant="muted">{m}</Typography>{" "}
                        <strong>{request && plan.state !== "no-kits" ? n(Math.round(plan.kitsForThis[m])) : "—"}</strong>
                      </Typography>
                    ))}
                  </Stack>
                </Box>
              </Stack>
            </Card>

            <Card sx={{ ...cardPad, gridColumn: "1 / -1", [threeColumns]: { gridColumn: "auto" } }}>
              <Stack spacing={{ xs: 1, sm: 1.5 }} sx={{ height: "100%", justifyContent: "space-between" }}>
                <Stack direction="row" sx={{ alignItems: "center", justifyContent: "space-between", my: { xs: -0.5, sm: 0 } }}>
                  <Typography variant="h2">{c.record}</Typography>
                  <Button startIcon={<Undo />} disabled={!past.length} onClick={undo} sx={{ minHeight: 44, textTransform: "none" }}>{c.undo}</Button>
                </Stack>
                <Choice full label={c.used} value={only} onChange={(kit) => { setOnly(kit); setTimes("1"); }}
                        options={[{ value: "auto", label: c.auto }, ...MATERIALS.map((m) => ({ value: m, label: m }))]} />
                <Box sx={{ display: "grid", gap: 1.5, gridTemplateColumns: "minmax(0, 2fr) minmax(0, 3fr)" }}>
                  <NumberField label={c.times} value={times} onChange={setTimes} disabled={!ready || !steps.length}
                    error={!ready || validRun ? null : steps.length ? c.range(1, String(steps.length)) : c.needTen} />
                  <Box sx={{ minWidth: 0 }}>
                    <Typography variant="muted" sx={{ mb: 0.5 }}>{c.reached}</Typography>
                    <TextField select size="small" fullWidth value={validRun ? attempts : ""}
                      disabled={!ready || !steps.length} onChange={(e) => setTimes(String(e.target.value))}
                      slotProps={{ select: { inputProps: { "aria-label": c.reached } }, input: { sx: { minHeight: 44 } } }}>
                      <MenuItem value="" disabled>—</MenuItem>
                      {steps.map(({ to }, i) => (
                        <MenuItem key={i} value={i + 1}>{c.phase(to.level)} · {to.exp} {c.expHead}</MenuItem>
                      ))}
                    </TextField>
                  </Box>
                </Box>
                <Stack direction="row" useFlexGap spacing={1.5} sx={{ flexWrap: "wrap",
                  "& button": { minHeight: 44, flex: "1 0 auto", whiteSpace: "nowrap", textTransform: "none" } }}>
                  <Button variant="contained" disabled={!validRun} onClick={() => save("super")}>
                    {c.super(validRun ? attempts : 1)}
                  </Button>
                  <Button variant="outlined" disabled={!validRun || steps[attempts - 1].certain} onClick={() => save("normal")}>{c.normal}</Button>
                </Stack>
                <Box role="status" sx={{ position: "absolute", width: "1px", height: "1px", overflow: "hidden", clipPath: "inset(50%)" }}>
                  {said}
                </Box>
              </Stack>
            </Card>
          </Box>

          <KitChart cells={table} request={shown} c={c} current={request !== null} />

          <CollectionFooter form={form} lang={lang} t={t} methods={c.methods} />
        </Stack>
      </Container>
    </>
  );
}
