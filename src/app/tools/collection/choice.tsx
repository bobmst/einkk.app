"use client";
import type { ReactNode } from "react";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";

/** One of a few choices, side by side; one is always chosen. */
export default function Choice<T extends string | number>({ label, value, options, onChange, full }: {
  label: string; value: T; options: { value: T; label: ReactNode }[]; onChange: (value: T) => void; full?: boolean;
}) {
  return (
    <ToggleButtonGroup exclusive color="primary" value={value} aria-label={label} fullWidth={full}
                       onChange={(_, next: T | null) => { if (next !== null) onChange(next); }}>
      {options.map((o) => (
        <ToggleButton key={o.value} value={o.value}
                      sx={{ minWidth: 48, minHeight: 44, px: 2, py: 0.5, textTransform: "none", lineHeight: 1.3 }}>
          {o.label}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  );
}
