// What an active player gets in a month, for weighing the kits (./plan.ts). Like the upgrade rules
// (./rules.ts), this is the one place that holds these numbers.
import type { Amounts } from "./solver/types";

/**
 * Upgrades (10 kits each) a month: dispatch without rerolls, the scrap shop, weekly missions, one Solo
 * Raid and the museum's share, and what combining spare R items gives (2.05 times: 11 SR and 3 SSR kits
 * each). Combining is already in, so don't add it again. From the project's own study of 2026-12-31
 * (study/report.md, "monthly income", kept outside this repo).
 */
export const MONTHLY_USES: Amounts = { R: 80.31657, SR: 18.41271, SSR: 5.719 };
/** The months of income the kits are weighed with: the site owner's choice, 2026-12-31. */
export const INCOME_MONTHS = 3;
