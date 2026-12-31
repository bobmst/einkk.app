"use client";
// The feedback dialog (#133), opened from the footer's "Report a problem". Built like the
// report form (MUI, the same Turnstile loader): optional type chips, the text (required,
// 1500 characters in every language, counted in code points), the page details sent with it
// (collapsed, so the player sees exactly what goes), Turnstile, Cancel / Send. The draft stays
// in localStorage until it is sent. A bottom sheet on phones, centred on desktop. The Worker
// checks everything again (worker/feedback.ts).
import { useEffect, useRef, useState } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import CircularProgress from "@mui/material/CircularProgress";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import Link from "@mui/material/Link";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { frozenAt } from "@/lib/clock";
import { FEEDBACK_TYPES, LANG_NAMES, serverName, type FeedbackType, type Lang, type Text } from "@/lib/i18n";
import type { Health, Season, Server } from "@/lib/outbox";
import { loadTurnstile } from "./report-form";

/** The most characters a piece of feedback may hold, in every language (the Worker's limit too). */
export const FEEDBACK_MAX_CHARS = 1500;
export const FEEDBACK_DRAFT = "einkk.feedback-draft";
/** Turnstile's widget height, kept free before it renders so the dialog doesn't grow. */
const TURNSTILE_HEIGHT = 65;

export function FeedbackLinks({ t, onOpen }: { t: Text; onOpen: () => void }) {
  return (
    <Stack direction="row" spacing={2} useFlexGap sx={{ flexWrap: "wrap", justifyContent: "center", rowGap: 0.5 }}>
      <Link component="button" type="button" onClick={onOpen} variant="note" sx={{ color: "text.secondary" }}>
        {t.feedback}
      </Link>
      <Link href="https://ko-fi.com/bobmst" target="_blank" rel="noopener" variant="note" sx={{ color: "text.secondary" }}>
        {t.support}
      </Link>
    </Stack>
  );
}

/** What the page showed when the dialog opened: sent with the feedback, and shown in it. */
export interface PageDetails {
  /** For collection feedback, this visible line also starts the submitted message. */
  collectionLine?: string;
  season: number | null;
  server: Server;
  lang: Lang;
  revision: number | null;
  state: Season["state"] | null;
}

interface Draft { types: FeedbackType[]; text: string }

/** Characters as players count them: code points, so an emoji or a CJK character is one. */
export const charCount = (text: string) => [...text].length;

export function readDraft(key: string): Draft {
  try {
    const raw = JSON.parse(localStorage.getItem(key) ?? "null") as Partial<Draft> | null;
    const types = Array.isArray(raw?.types)
      ? FEEDBACK_TYPES.filter((type) => (raw.types as unknown[]).includes(type)) : [];
    return { types, text: typeof raw?.text === "string" ? raw.text : "" };
  } catch {
    return { types: [], text: "" };              // no storage (private mode) or a broken draft
  }
}

function saveDraft(key: string, draft: Draft) {
  try {
    if (!draft.text && !draft.types.length) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(draft));
  } catch {
    // no storage: the draft lives only while the dialog is open
  }
}

/** The page details as one line: S44 · KR · English · revision 12 · Live. */
export function detailsLine(d: PageDetails, t: Text): string {
  if (d.collectionLine) return d.collectionLine;
  return [
    d.season !== null ? `S${d.season}` : null,
    serverName(d.lang, d.server),
    LANG_NAMES[d.lang],
    d.revision !== null ? t.feedbackRevision(d.revision) : null,
    d.state ? t.states[d.state] : null,
  ].filter(Boolean).join(" · ");
}

export default function FeedbackForm({ open, onClose, health, details, t }: {
  open: boolean; onClose: () => void; health: Health | null | undefined; details: PageDetails; t: Text;
}) {
  return (
    <Dialog open={open} onClose={onClose} fullWidth aria-labelledby="feedback-title"
            sx={{ "& .MuiDialog-container": { alignItems: { xs: "flex-end", sm: "center" } } }}
            slotProps={{ paper: { sx: {
              m: { xs: 0, sm: 4 }, width: "100%", maxWidth: { xs: "100%", sm: 560 },
              maxHeight: { xs: "92vh", sm: "calc(100% - 64px)" },
              borderRadius: { xs: "16px 16px 0 0", sm: 2 },
            } } }}>
      {/* a new body each time it opens: a fresh Turnstile, and the sent state starts over */}
      {open && <FeedbackBody onClose={onClose} health={health} details={details} t={t} />}
    </Dialog>
  );
}

export function FeedbackBody({ onClose, health, details, t }: {
  onClose: () => void; health: Health | null | undefined; details: PageDetails; t: Text;
}) {
  const draftKey = details.collectionLine ? `${FEEDBACK_DRAFT}.collection` : FEEDBACK_DRAFT;
  const [draft, setDraft] = useState<Draft>(() => readDraft(draftKey));
  const [token, setToken] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);              // a new Turnstile widget per try
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number | null>(null);   // kept once sent: no jump

  // a frozen preview clock has no intake either (the report form's rule)
  const available = frozenAt() === null && Boolean(health?.intake && health.turnstile_site_key);

  useEffect(() => { saveDraft(draftKey, draft); }, [draftKey, draft]);

  useEffect(() => {
    if (!available || sent || !box) return;
    let id: string | null = null;
    let cancelled = false;
    loadTurnstile().then((ts) => {
      if (cancelled) return;
      id = ts.render(box, {
        sitekey: health?.turnstile_site_key,
        callback: (tok: string) => setToken(tok),
        "expired-callback": () => setToken(null),
        "error-callback": () => setToken(null),
      });
    }, () => setError(t.feedbackUnavailable));
    return () => {
      cancelled = true;
      setToken(null);
      if (id) window.turnstile?.remove(id);
    };
  }, [available, sent, box, attempt, health?.turnstile_site_key, t.feedbackUnavailable]);

  const message = details.collectionLine ? `${details.collectionLine}\n${draft.text}` : draft.text;
  const count = charCount(message);
  const tooLong = count > FEEDBACK_MAX_CHARS;
  const empty = draft.text.trim() === "";

  function toggle(type: FeedbackType) {
    setDraft((d) => ({ ...d, types: d.types.includes(type)
      ? d.types.filter((x) => x !== type) : FEEDBACK_TYPES.filter((x) => x === type || d.types.includes(x)) }));
  }

  async function send() {
    if (!token || empty || tooLong) return;
    setSending(true);
    setError(null);
    try {
      const response = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          types: draft.types, text: message, season: details.season, server: details.server,
          lang: details.lang, revision: details.revision, state: details.state, turnstile_token: token,
        }),
      });
      if (response.status === 201) {
        setHeight(body.current?.offsetHeight ?? null);
        setDraft({ types: [], text: "" });
        setSent(true);
      } else {
        const code = ((await response.json().catch(() => ({}))) as { error?: string }).error ?? "";
        setError(t.feedbackErrors[code] || (code === "intake_not_configured" ? t.feedbackUnavailable : t.errors[code])
          || t.errors.other);
        setAttempt((n) => n + 1);                          // tokens are single-use
      }
    } catch {
      setError(t.errors.other);
      setAttempt((n) => n + 1);
    }
    setSending(false);
  }

  return (
    <Box ref={body} data-testid="feedback-body" sx={{ display: "flex", flexDirection: "column", minHeight: 0,
      ...(height ? { height } : {}) }}>
      <DialogTitle id="feedback-title">{t.feedbackTitle}</DialogTitle>
      {sent ? (
        <>
          <DialogContent sx={{ display: "flex", alignItems: "center", justifyContent: "center" }}>
            <Alert severity="success" role="status">{t.feedbackSent}</Alert>
          </DialogContent>
          <DialogActions>
            <Button variant="contained" onClick={onClose}>{t.feedbackClose}</Button>
          </DialogActions>
        </>
      ) : health === undefined ? (
        <DialogContent sx={{ textAlign: "center" }}>
          <CircularProgress size={24} aria-label={t.feedbackTitle} />
        </DialogContent>
      ) : !available ? (
        <>
          <DialogContent>
            <Typography variant="muted">{t.feedbackUnavailable}</Typography>
          </DialogContent>
          <DialogActions>
            <Button onClick={onClose}>{t.feedbackClose}</Button>
          </DialogActions>
        </>
      ) : (
        <>
          <DialogContent>
            <Stack spacing={2}>
              <Stack spacing={1}>
                <Typography variant="subtitle2" id="feedback-types">{t.feedbackTypes}</Typography>
                <Stack direction="row" useFlexGap role="group" aria-labelledby="feedback-types"
                       sx={{ flexWrap: "wrap", gap: 1 }}>
                  {FEEDBACK_TYPES.map((type) => {
                    const on = draft.types.includes(type);
                    return (
                      <Chip key={type} label={t.feedbackTypeNames[type]} onClick={() => toggle(type)}
                            color={on ? "primary" : "default"} variant={on ? "filled" : "outlined"}
                            aria-pressed={on} data-type={type} />
                    );
                  })}
                </Stack>
              </Stack>

              <Stack spacing={0.5}>
                <TextField label={t.feedbackText} required multiline rows={7} value={draft.text}
                           placeholder={details.collectionLine ? undefined : t.feedbackPlaceholder}
                           onChange={(e) => setDraft((d) => ({ ...d, text: e.target.value }))}
                           error={tooLong} slotProps={{ inputLabel: { shrink: true } }} />
                <Typography variant="note" data-testid="feedback-count" aria-live="polite"
                            sx={{ textAlign: "right", color: tooLong ? "error.main" : undefined }}>
                  {count} / {FEEDBACK_MAX_CHARS}
                </Typography>
              </Stack>

              {/* collapsed: the player can see exactly what goes with the text, nothing else */}
              <Box component="details" sx={{ "& summary": { cursor: "pointer" } }}>
                <Typography component="summary" variant="body2" sx={{ color: "text.secondary" }}>
                  {t.feedbackDetails}
                </Typography>
                <Typography variant="body2" data-testid="feedback-details" sx={{ mt: 0.5, pl: 2, overflowWrap: "anywhere" }}>
                  {detailsLine(details, t)}
                </Typography>
              </Box>

              <Box ref={setBox} sx={{ minHeight: TURNSTILE_HEIGHT }} />
              {error && <Alert severity="error">{error}</Alert>}
            </Stack>
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button onClick={onClose}>{t.feedbackCancel}</Button>
            <Button variant="contained" disabled={!token || empty || tooLong || sending} onClick={send}>
              {sending ? t.sending : t.feedbackSend}
            </Button>
          </DialogActions>
        </>
      )}
    </Box>
  );
}
