import type { Metadata, Viewport } from "next";
import { Roboto } from "next/font/google";
import InitColorSchemeScript from "@mui/material/InitColorSchemeScript";
import { AppRouterCacheProvider } from "@mui/material-nextjs/v16-appRouter";
import { siteOrigin } from "@/lib/site";
import Providers from "./providers";

const roboto = Roboto({
  weight: ["400", "500", "700"],
  subsets: ["latin"],
  display: "swap",
  variable: "--font-roboto",
});

export const metadata: Metadata = {
  metadataBase: new URL(siteOrigin(process.env)),
  title: {
    default: "Einkk's Simulation Room — NIKKE Solo Raid border forecasts",
    template: "%s | Einkk's Simulation Room",
  },
  description:
    "Per-server forecasts of the NIKKE Solo Raid ranking borders, with honest ranges, updated during the raid.",
  openGraph: {
    type: "website",
    url: "/",
    siteName: "Einkk's Simulation Room",
    title: "Einkk's Simulation Room — NIKKE Solo Raid border forecasts",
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
        {/* Reserve the stored desktop width before the first paint, even before hydration. */}
        <script dangerouslySetInnerHTML={{ __html: `try{if(localStorage.getItem("site.nav")==="open")document.documentElement.dataset.nav="open"}catch{}` }} />
        <InitColorSchemeScript attribute="class" />
        <AppRouterCacheProvider>
          <Providers>{children}</Providers>
        </AppRouterCacheProvider>
      </body>
    </html>
  );
}
