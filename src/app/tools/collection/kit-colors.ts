// The rarities' colours, for text and marks only: at least 4.5:1 on the paper and on the current
// row, in light and dark. Never the only sign: the rarity or the mark's shape is always there too.
import type { Theme } from "@mui/material/styles";
import type { Material } from "@/lib/collection/plan";

const COLORS: Record<Material, { light: string; dark: string }> = {
  R: { light: "#0056A6", dark: "#78BAFF" },
  SR: { light: "#7635A9", dark: "#D5A6FF" },
  SSR: { light: "#865600", dark: "#FFD166" },
};

export const kitColor = (kit: Material) => (theme: Theme) =>
  ({ color: COLORS[kit].light, ...theme.applyStyles("dark", { color: COLORS[kit].dark }) });
