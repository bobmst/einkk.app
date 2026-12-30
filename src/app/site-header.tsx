"use client";
// The header every page shares: the name, the way to the site's other page, language and theme.
// On a phone the page links are a row of their own; from md (900px) they sit beside the name.
import { useEffect, type ReactNode } from "react";
import AppBar from "@mui/material/AppBar";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import IconButton from "@mui/material/IconButton";
import MenuItem from "@mui/material/MenuItem";
import Select from "@mui/material/Select";
import Toolbar from "@mui/material/Toolbar";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { useColorScheme } from "@mui/material/styles";
import DarkModeOutlined from "@mui/icons-material/DarkModeOutlined";
import LightModeOutlined from "@mui/icons-material/LightModeOutlined";
import TranslateOutlined from "@mui/icons-material/TranslateOutlined";
import { HTML_LANG, LANG_NAMES, LANGS, langStore, type Lang, type Text } from "@/lib/i18n";
import { chooseMode } from "@/lib/theme-storage";

function ThemeToggle({ label }: { label: string }) {
  const { mode, systemMode, setMode } = useColorScheme();
  if (!mode) return <Box sx={{ width: 40 }} />;           // not resolved before hydration
  const dark = (mode === "system" ? systemMode : mode) === "dark";
  return (
    <Tooltip title={label}>
      <IconButton onClick={() => {
        const next = dark ? "light" : "dark";
        chooseMode(next);                                 // the one write this tab makes (#62)
        setMode(next);
      }} aria-label={label}>
        {dark ? <LightModeOutlined /> : <DarkModeOutlined />}
      </IconButton>
    </Tooltip>
  );
}

export type SitePage = "raid" | "collection";

export default function SiteHeader({ page, tagline, lang, t, children }: {
  page: SitePage; tagline: string; lang: Lang; t: Text; children?: ReactNode;
}) {
  useEffect(() => {
    document.documentElement.lang = HTML_LANG[lang];
  }, [lang]);
  const home = page === "raid";
  const links: { page: SitePage; href: string; label: string }[] = [
    { page: "raid", href: "/", label: t.navRaid },
    { page: "collection", href: "/tools/collection", label: t.navCollection },
  ];
  return (
    <AppBar position="sticky" color="inherit" elevation={0}
            sx={{ borderBottom: 1, borderColor: "divider", bgcolor: "background.paper" }}>
      <Toolbar sx={{ gap: 1, flexWrap: { xs: "wrap", md: "nowrap" }, rowGap: 0 }}>
        <Box sx={{ flex: { xs: 1, md: "none" }, minWidth: 0, py: { xs: 0.5, md: 0 } }}>
          {/* the page's own name is its h1: the site's on the home page, the tagline elsewhere */}
          <Typography variant="h6" component={home ? "h1" : "p"} sx={{ fontWeight: 700, lineHeight: 1.2 }}>
            einkk.app
          </Typography>
          <Typography variant="note" component={home ? "p" : "h1"} noWrap>{tagline}</Typography>
        </Box>
        <Box component="nav" sx={{
          display: "flex", alignSelf: "stretch", order: { xs: 1, md: 0 },
          width: { xs: "100%", md: "auto" }, flex: { md: 1 }, ml: { md: 3 },
        }}>
          {links.map((l) => (
            <ButtonBase key={l.page} component="a" href={l.href} aria-current={l.page === page ? "page" : undefined}
                        sx={{
                          flex: { xs: 1, md: "none" }, minHeight: 44, px: 2, typography: "body2", textAlign: "center",
                          borderBottom: 2, borderColor: l.page === page ? "primary.main" : "transparent",
                          color: l.page === page ? "primary.main" : "text.secondary",
                          fontWeight: l.page === page ? 700 : 400,
                          "&.Mui-focusVisible": { outline: 2, outlineColor: "primary.main", outlineOffset: -2 },
                        }}>
              {l.label}
            </ButtonBase>
          ))}
        </Box>
        <TranslateOutlined fontSize="small" sx={{ color: "text.secondary" }} />
        <Select variant="standard" disableUnderline size="small" value={lang}
                onChange={(e) => langStore.set(e.target.value as Lang)}
                inputProps={{ "aria-label": t.language }}>
          {LANGS.map((l) => <MenuItem key={l} value={l}>{LANG_NAMES[l]}</MenuItem>)}
        </Select>
        <ThemeToggle label={t.theme} />
      </Toolbar>
      {children}
    </AppBar>
  );
}
