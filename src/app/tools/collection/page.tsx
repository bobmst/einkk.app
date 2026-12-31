import type { Metadata } from "next";
import { work } from "@/lib/collection/plan";
import { DEFAULT_REQUEST } from "@/lib/collection/store";
import { collectionText } from "@/lib/collection/text";
import { text } from "@/lib/i18n";
import CollectionPlanner from "./planner";

const { siteName } = text("en");
const title = `${siteName} — ${collectionText("en").title}`;
const description = "Which Maintenance Kit to use now, how many Collection Items your kits finish on average, and a kit chart for every level.";

export const metadata: Metadata = {
  description,
  openGraph: { type: "website", url: "/tools/collection", siteName, title, description },
};

// A static page: everything is worked out in the browser, with no /api request (docs/ARCHITECTURE.md).
export default function CollectionPage() {
  return <CollectionPlanner first={{ request: DEFAULT_REQUEST, work: work(DEFAULT_REQUEST) }} />;
}
