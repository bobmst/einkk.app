"use client";
// The collection upgrade page (/tools/collection): which kit to use now, what the stock is good for,
// buttons to record each result, and the kit chart. All of it is worked out here in the browser
// (src/lib/collection); the page makes no request, and what the player types stays in this browser.
import { Fragment, useId, useMemo, useState, useSyncExternalStore } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import Container from "@mui/material/Container";
import Divider from "@mui/material/Divider";
import Link from "@mui/material/Link";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import Undo from "@mui/icons-material/Undo";
import { MATERIALS, R_FIRST, hasUse, record, topKits, type Material, type Request } from "@/lib/collection/plan";
import { ITEMS, MAX_LEVEL, TARGETS } from "@/lib/collection/rules";
import { MAX_KITS, formStore, maxExp, read, type Field, type Form } from "@/lib/collection/store";
import { collectionText } from "@/lib/collection/text";
import { useWork, type Answer } from "@/lib/collection/use-work";
import { LOCALES, langStore, text } from "@/lib/i18n";
import SiteHeader from "../../site-header";
import KitChart from "./chart";
import Choice from "./choice";
import { kitColor } from "./kit-colors";

const CREDITS = [
  { name: "SHIKI1255", href: "https://github.com/SHIKI1255/nikke-sr-collection-planner" },
  { name: "クラウンとチャイム", href: "https://bbs.nga.cn/read.php?tid=40557391" },
];
const UNDO_STEPS = 100;
const cardPad = { p: { xs: 2, md: 2.5 } };

function NumberField({ label, value, error, disabled, placeholder, color, onChange }: {
  label: string; value: string; error: string | null; disabled?: boolean; placeholder?: string;
  color?: ReturnType<typeof kitColor>; onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography component="label" htmlFor={id} variant="muted"
                  sx={[{ display: "block", mb: 0.5 }, color ? (theme) => ({ ...color(theme), fontWeight: 700 }) : false]}>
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

/** `first`: the answer for the empty form, worked out when the page is built (page.tsx). */
export default function CollectionPlanner({ first }: { first: Answer }) {
  const lang = useSyncExternalStore(langStore.subscribe, langStore.get, langStore.server);
  const form = useSyncExternalStore(formStore.subscribe, formStore.get, formStore.server);
  const [past, setPast] = useState<Form[]>([]);          // the forms before each recorded result
  const [chosen, setChosen] = useState<Material | null>(null);     // of several best kits, the one used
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
    setPast([]);
    setSaid("");
    formStore.set(next);
  };
  const setAt = (change: Partial<typeof at>) =>
    edit({ ...form, at: { ...form.at, [form.item]: { ...at, ...change } } });
  const error = (field: Field, message: string) => (wrong?.has(field) ? message : null);

  const ok = request !== null && plan.state === "ok";
  // every kit that is the best here; the player says which of them they used, the plan's own at first
  const best = ok ? topKits(plan.now) : [];
  const kit = ok ? best.find((m) => m === chosen) ?? plan.kit : null;
  const anyKits = MATERIALS.some((m) => shown.kits[m] > 0);
  const headline = !request ? c.invalid
    : plan.state === "done" ? c.done
    : plan.state === "no-kits" ? (anyKits ? c.needTen : c.noKits) : null;

  const save = (result: "normal" | "super") => {
    if (request !== shown) return;                       // the plan for these fields is still on its way
    const next = request && kit && record(request, kit, result);
    if (!next) return;
    setPast([...past.slice(1 - UNDO_STEPS), form]);
    setSaid(c.recorded(kit, next.start.level, next.start.exp));
    formStore.set({
      ...form,
      at: { ...form.at, [form.item]: { ...at, level: String(next.start.level), exp: String(next.start.exp) } },
      kits: { ...form.kits, [kit]: String(next.kits[kit]) },
    });
  };
  const undo = () => {
    const last = past.at(-1);
    if (!last) return;
    setPast(past.slice(0, -1));
    setSaid(c.undo);
    formStore.set(last);
  };

  // nothing entered yet is no answer; kits that are too few for one upgrade are a real 0
  const numbers = request && (plan.state !== "no-kits" || anyKits) ? plan : null;
  const pct = numbers && Math.round(numbers.chance * 100);

  return (
    <>
      <SiteHeader page="collection" tagline={c.title} lang={lang} t={t} />
      <Container maxWidth={false} sx={{ py: { xs: 2, md: 3 }, maxWidth: 1240 }}>
        <Stack spacing={{ xs: 1.5, md: 2 }}>
          <Box sx={{ display: "grid", gap: { xs: 1.5, md: 2.5 },
                     gridTemplateColumns: { xs: "minmax(0, 1fr)", md: "minmax(0, 5fr) minmax(0, 7fr)" } }}>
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
                    <NumberField key={m} label={m} color={kitColor(m)} value={form.kits[m]} placeholder="0"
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
                        {best.map((m, i) => (
                          <Fragment key={m}>{i > 0 && " / "}<Box component="span" sx={kitColor(m)}>{m}</Box></Fragment>
                        ))}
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
                    [c.chance(at.target), pct === null ? "—" : pct === 100 || pct === 0 ? `${pct}%` : c.about(pct)],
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
                        <Box component="span" sx={[kitColor(m), { fontWeight: 700 }]}>{m}</Box>{" "}
                        {request && plan.state !== "no-kits" ? n(Math.round(plan.kitsForThis[m])) : "—"}
                      </Typography>
                    ))}
                  </Stack>
                </Stack>
                <Box>
                  <Stack direction="row" sx={{ alignItems: "center", justifyContent: "space-between" }}>
                    <Stack direction="row" useFlexGap spacing={1} sx={{ alignItems: "center", flexWrap: "wrap", mb: best.length > 1 ? 1 : 0 }}>
                      <Typography variant="subtitle2" component="h3">{c.record}</Typography>
                      {kit && best.length > 1 && (
                        <Choice label={c.used} value={kit} onChange={setChosen} options={best.map((m) => ({ value: m, label: m }))} />
                      )}
                    </Stack>
                    <Button startIcon={<Undo />} disabled={!past.length} onClick={undo} sx={{ minHeight: 44 }}>{c.undo}</Button>
                  </Stack>
                  <Box sx={{ display: "grid", gap: 1.5, gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
                    <Button variant="contained" disabled={!kit} onClick={() => save("normal")} sx={{ minHeight: 44 }}>{c.normal}</Button>
                    <Button variant="outlined" disabled={!kit} onClick={() => save("super")} sx={{ minHeight: 44 }}>{c.super}</Button>
                  </Box>
                  <Box role="status" sx={{ position: "absolute", width: "1px", height: "1px", overflow: "hidden", clipPath: "inset(50%)" }}>
                    {said}
                  </Box>
                </Box>
              </Stack>
            </Card>
          </Box>

          {/* only where it helps: an SR item not yet at the level a traded R item starts from */}
          {request?.item === "SR" && request.start.level < 5 && (
            <Typography variant="muted">{c.rFirst(R_FIRST.traded, R_FIRST.direct)}</Typography>
          )}

          <KitChart cells={table} now={plan.state === "ok" ? plan.now : null} request={shown} c={c} current={request !== null}
                    note={!request ? c.lastInput : hasUse(shown.kits) ? null : "sample"} />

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
