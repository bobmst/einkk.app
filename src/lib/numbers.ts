// Number helpers shared by the forecast view and the report form.
import type { ChangeEvent } from "react";
import type { Lang } from "./i18n";
import type { Cell, RankCell } from "./outbox";

/** Digits only, then grouped by thousands: "27635537449" -> "27,635,537,449". */
export function groupDigits(input: string): string {
  return input.replace(/\D/g, "").replace(/^0+(?=\d)/, "").replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/**
 * An edited damage box regrouped, and where its caret goes: after as many
 * digits as it was after, so an edit mid-number doesn't throw the caret to the
 * end. Deleting only a comma deletes the digit beside it instead (the comma
 * would just come back).
 */
export function regroup(raw: string, caret: number, previous: string, inputType = ""):
  { value: string; caret: number } {
  let digits = raw.replace(/\D/g, "");
  let before = raw.slice(0, caret).replace(/\D/g, "").length;
  if (raw.length < previous.length && digits === previous.replace(/\D/g, "")) {
    if (inputType === "deleteContentForward") {
      digits = digits.slice(0, before) + digits.slice(before + 1);
    } else if (before > 0) {
      digits = digits.slice(0, before - 1) + digits.slice(before);
      before -= 1;
    }
  }
  const stripped = digits.replace(/^0+(?=\d)/, "");
  before = Math.max(0, before - (digits.length - stripped.length));
  const value = groupDigits(stripped);
  let at = 0;
  for (let seen = 0; at < value.length && seen < before; at++) if (/\d/.test(value[at])) seen++;
  return { value, caret: at };
}

/** onChange for a damage box: regroups it in place, keeps the caret, returns the new value. */
export function regroupField(e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
  previous: string): string {
  const input = e.target;
  const next = regroup(input.value, input.selectionStart ?? input.value.length, previous,
    (e.nativeEvent as InputEvent).inputType);
  // written now, React finds the box already showing its state and leaves the caret be
  input.value = next.value;
  input.setSelectionRange(next.caret, next.caret);
  return next.value;
}

/** A whole in-game score ("27,635,537,449") as 0.1B units (276.355…), or null. */
export function scoreToTenthB(input: string): number | null {
  const digits = input.replace(/\D/g, "");
  return digits ? Number(digits) / 1e8 : null;
}

/** Short axis label for a 0.1B value: "220" (亿/億/억) or "22B". */
export function axisDamage(lang: Lang, value: number): string {
  return lang === "en" || lang === "es" ? `${(value / 10).toFixed(0)}B` : value.toFixed(0);
}

export type Placement = { kind: "above" | "below"; percentile: number } | { kind: "at"; percentile: number };

/**
 * Where a damage (0.1B) lands on a server's curve: the percentile at which the
 * curve crosses it, interpolated in log(percentile) between the published
 * cells. Above the best cell or below the last one, says so instead.
 */
export function placement(cells: Cell[], value: number): Placement | null {
  const sorted = [...cells].sort((a, b) => a.percentile - b.percentile);
  if (sorted.length < 2) return null;
  if (value >= sorted[0].value) return { kind: "above", percentile: sorted[0].percentile };
  const last = sorted[sorted.length - 1];
  if (value < last.value) return { kind: "below", percentile: last.percentile };
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (value <= a.value && value >= b.value) {
      const t = a.value === b.value ? 0 : (a.value - value) / (a.value - b.value);
      const log = Math.log(a.percentile) + t * (Math.log(b.percentile) - Math.log(a.percentile));
      return { kind: "at", percentile: Math.exp(log) };
    }
  }
  return null;
}

export type RankPlacement =
  | { kind: "above"; rank: number }
  | { kind: "between"; above: number; below: number }
  | { kind: "below"; rank: number };

/**
 * Where a damage (0.1B) sits among the in-game rank forecasts (#50, #100, ...): at or
 * above the best one, between two, or below the last. Ranks are their own axis, so this
 * never says which rank the damage is, only which forecasts it clears.
 */
export function rankPlacement(cells: RankCell[], value: number): RankPlacement | null {
  const sorted = [...cells].sort((a, b) => a.rank - b.rank);
  if (sorted.length === 0) return null;
  if (value >= sorted[0].value) return { kind: "above", rank: sorted[0].rank };
  for (let i = 1; i < sorted.length; i++) {
    if (value >= sorted[i].value) return { kind: "between", above: sorted[i - 1].rank, below: sorted[i].rank };
  }
  return { kind: "below", rank: sorted[sorted.length - 1].rank };
}

/** The curve's value at a rank percentile, interpolated in log(percentile); the nearest cell beyond them. */
export function valueAt(cells: Cell[], pc: number): number | null {
  const sorted = [...cells].sort((a, b) => a.percentile - b.percentile);
  if (sorted.length === 0) return null;
  if (pc <= sorted[0].percentile) return sorted[0].value;
  const last = sorted[sorted.length - 1];
  if (pc >= last.percentile) return last.value;
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (pc >= a.percentile && pc <= b.percentile) {
      const t = (Math.log(pc) - Math.log(a.percentile)) / (Math.log(b.percentile) - Math.log(a.percentile));
      return a.value + t * (b.value - a.value);
    }
  }
  return null;
}

/**
 * A damage that looks a digit short or a digit long for its rank: "low" under a
 * third of where that rank's line should be by now (so day 1's small scores
 * never trip it), "high" over four times that rank's final forecast. A wrong
 * digit count is a factor of ten, so ordinary spread stays clear of both. Past
 * the curve's last cell only "high" is checked: damage falls with rank, so the
 * last cell's value bounds every rank below it from above, but says nothing of
 * how low an ordinary score down there can be. `progress` is how far the line has come (0..1,
 * the forecast's `state.line_progress`; 1 for a final result); without it "low" isn't checked.
 */
export function digitCheck(cells: Cell[], pc: number, tenthB: number, progress: number | null): "low" | "high" | null {
  const past = cells.length > 0 && pc > Math.max(...cells.map((c) => c.percentile));
  const expected = valueAt(cells, pc);                       // the last cell's value past it
  if (!expected) return null;
  if (tenthB > 4 * expected) return "high";
  if (!past && progress !== null && tenthB < (expected * progress) / 3) return "low";
  return null;
}
