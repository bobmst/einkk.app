import type { Metadata, Viewport } from "next";
import { Roboto } from "next/font/google";
import InitColorSchemeScript from "@mui/material/InitColorSchemeScript";
import { AppRouterCacheProvider } from "@mui/material-nextjs/v16-appRouter";
import { text } from "@/lib/i18n";
import { NAV_SCRIPT } from "@/lib/nav";
import { siteOrigin } from "@/lib/site";
import Providers from "./providers";

const roboto = Roboto({
  weight: ["400", "500", "700"],
  subsets: ["latin"],
  display: "swap",
  variable: "--font-roboto",
});

const { siteName, tagline } = text("en");
const title = `${siteName} — ${tagline}`;

export const metadata: Metadata = {
  metadataBase: new URL(siteOrigin(process.env)),
  // the tab's title is in src/app/site-header.tsx, in the player's language
  description:
    "Per-server forecasts of the NIKKE Solo Raid ranking borders, with honest ranges, updated during the raid.",
  openGraph: {
    type: "website",
    url: "/",
    siteName,
    title,
    description: "Top 3% border forecasts for every NIKKE server, updated during the Solo Raid.",
  },
  // the card's picture is src/app/opengraph-image.png (+ .alt.txt): Next adds og:image and its
  // size, type and alt to every page, and twitter:image from it (scripts/share-image.mjs, #120)
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={roboto.variable} suppressHydrationWarning>
      <body>
        {/* before the first paint: an open sidebar never shows closed first */}
        <script dangerouslySetInnerHTML={{ __html: NAV_SCRIPT }} />
        <InitColorSchemeScript attribute="class" />
        <AppRouterCacheProvider>
          <Providers>{children}</Providers>
        </AppRouterCacheProvider>
      </body>
    </html>
  );
}
