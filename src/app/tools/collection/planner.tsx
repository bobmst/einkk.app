"use client";
// The collection upgrade page (/tools/collection): which kit to use now, what the stock is good for,
// controls to record a run, and the kit chart. All of it is worked out here in the browser
// (src/lib/collection); the page makes no request, and what the player types stays in this browser.
import { useId, useMemo, useState, useSyncExternalStore } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import Container from "@mui/material/Container";
import Divider from "@mui/material/Divider";
import Link from "@mui/material/Link";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import Undo from "@mui/icons-material/Undo";
import { MATERIALS, recordRun, runOf, type Material, type Request } from "@/lib/collection/plan";
import { ITEMS, MAX_LEVEL, TARGETS } from "@/lib/collection/rules";
import { MAX_KITS, formStore, maxExp, read, whole, type Field, type Form } from "@/lib/collection/store";
import { collectionText } from "@/lib/collection/text";
import { useWork, type Answer } from "@/lib/collection/use-work";
import { LOCALES, langStore, text } from "@/lib/i18n";
import SiteHeader from "../../site-header";
import KitChart from "./chart";
import Choice from "./choice";

const CREDITS = [
  { name: "SHIKI1255", href: "https://github.com/SHIKI1255/nikke-sr-collection-planner" },
  { name: "クラウンとチャイム", href: "https://bbs.nga.cn/read.php?tid=40557391" },
];
const UNDO_STEPS = 100;
const cardPad = { p: { xs: 2, md: 2.5 } };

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

  return (
    <>
      <SiteHeader page="collection" tagline={c.title} lang={lang} t={t} />
      <Container maxWidth={false} sx={{ py: { xs: 2, md: 3 }, maxWidth: 1240, containerType: "inline-size" }}>
        <Stack spacing={{ xs: 1.5, md: 2 }}>
          <Box sx={{ display: "grid", gap: { xs: 1.5, md: 2.5 },
                     gridTemplateColumns: "minmax(0, 1fr)", "@container (min-width: 840px)": { gridTemplateColumns: "minmax(0, 5fr) minmax(0, 7fr)" } }}>
            <Card sx={cardPad}>
              <Stack spacing={1.75}>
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
                <Divider />
                <Typography variant="subtitle2" component="h3">{c.kits}</Typography>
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
              <Stack spacing={1.75} sx={{ height: "100%", justifyContent: "space-between" }}>
                <Stack direction="row" useFlexGap sx={{ flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", columnGap: 2 }}>
                  <Box>
                    <Typography variant="note" component="h2">{c.now}</Typography>
                    <Typography variant="h1" component="p" data-testid="use-now"
                                sx={{ fontSize: headline ? { xs: 22, md: 26 } : { xs: 26, md: 32 }, lineHeight: 1.3 }}>
                      {headline ?? <>
                        {c.use[0]}
                        {plan.kit}
                        {c.use[1]}
                      </>}
                    </Typography>
                  </Box>
                  {request && plan.state !== "done" && (
                    <Typography variant="muted" sx={{ whiteSpace: "nowrap" }}>{c.phase(`${shown.start.level} → ${shown.target}`)}</Typography>
                  )}
                </Stack>
                <Box sx={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
                  {[
                    [c.count(at.target), ok ? c.items(n(plan.count, 1)) : numbers && plan.state === "no-kits" ? c.items(n(0)) : "—"],
                    [c.chance, pct === null ? "—" : pct === 100 || pct === 0 ? `${pct}%` : c.about(pct)],
                  ].map(([label, value], i) => (
                    <Stack key={i} sx={{ justifyContent: "space-between",
                      ...(i ? { pl: { xs: 2, md: 3 }, borderLeft: 1, borderColor: "divider" } : { pr: 1.5 }) }}>
                      <Typography variant="muted">{label}</Typography>
                      <Typography variant="h1" component="p" data-testid={i ? "chance" : "count"}>{value}</Typography>
                    </Stack>
                  ))}
                </Box>
                <Stack direction="row" useFlexGap sx={{ flexWrap: "wrap", justifyContent: "space-between", columnGap: 2, rowGap: 0.5,
                                                         py: 1.5, borderTop: 1, borderBottom: 1, borderColor: "divider" }}>
                  <Typography variant="muted">{c.usage}</Typography>
                  <Stack direction="row" spacing={2}>
                    {MATERIALS.map((m) => (
                      <Typography key={m} variant="body2" sx={{ whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>
                        <Box component="span" sx={{ fontWeight: 700 }}>{m}</Box>{" "}
                        {request && plan.state !== "no-kits" ? n(Math.round(plan.kitsForThis[m])) : "—"}
                      </Typography>
                    ))}
                  </Stack>
                </Stack>
                <Box>
                  <Stack direction="row" sx={{ alignItems: "center", justifyContent: "space-between" }}>
                    <Typography variant="subtitle2" component="h3">{c.record}</Typography>
                    <Button startIcon={<Undo />} disabled={!past.length} onClick={undo} sx={{ minHeight: 44 }}>{c.undo}</Button>
                  </Stack>
                  <Stack spacing={1.5}>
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
                      <Button variant="outlined" disabled={!validRun} onClick={() => save("normal")}>{c.normal}</Button>
                    </Stack>
                  </Stack>
                  <Box role="status" sx={{ position: "absolute", width: "1px", height: "1px", overflow: "hidden", clipPath: "inset(50%)" }}>
                    {said}
                  </Box>
                </Box>
              </Stack>
            </Card>
          </Box>

          <KitChart cells={table} now={plan.now} request={shown} c={c} current={request !== null} />

          <Typography variant="note" component="p" sx={{ textAlign: "center", pt: 1, pb: 2 }}>
            {c.methods}{" "}
            {CREDITS.map((x, i) => (
              <span key={x.href}>
                {i > 0 && " · "}
                <Link href={x.href} target="_blank" rel="noopener">{x.name}</Link>
              </span>
            ))}
          </Typography>
        </Stack>
      </Container>
    </>
  );
}
