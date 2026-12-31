"use client";
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import AppBar from "@mui/material/AppBar";
import Drawer from "@mui/material/Drawer";
import GlobalStyles from "@mui/material/GlobalStyles";
import IconButton from "@mui/material/IconButton";
import List from "@mui/material/List";
import ListItemButton from "@mui/material/ListItemButton";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import Toolbar from "@mui/material/Toolbar";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { useColorScheme } from "@mui/material/styles";
import DarkModeOutlined from "@mui/icons-material/DarkModeOutlined";
import LightModeOutlined from "@mui/icons-material/LightModeOutlined";
import TranslateOutlined from "@mui/icons-material/TranslateOutlined";
import MenuIcon from "@mui/icons-material/Menu";
import ChevronLeft from "@mui/icons-material/ChevronLeft";
import { HTML_LANG, LANG_NAMES, LANGS, langStore, siteNames, navigation, type Lang, type Text } from "@/lib/i18n";
import { chooseMode } from "@/lib/theme-storage";

export type SitePage = "raid" | "collection";

function Settings({ lang, t }: { lang: Lang; t: Text }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const { mode, systemMode, setMode } = useColorScheme();
  const dark = (mode === "system" ? systemMode : mode) === "dark";
  const toggle = () => {
    const next = dark ? "light" : "dark";
    chooseMode(next);
    setMode(next);
  };
  return (
    <Stack sx={{ mt: "auto", "& .MuiListItemButton-root": { minHeight: 48 }, borderTop: 1, borderColor: "divider", py: 1 }}>
      <Tooltip title={t.language} placement="right">
        <ListItemButton aria-label={t.language} aria-haspopup="menu" aria-expanded={!!anchor}
                        onClick={(e) => setAnchor(e.currentTarget)}>
          <TranslateOutlined />
          <Typography className="nav-label" sx={{ ml: 2 }}>{LANG_NAMES[lang]}</Typography>
        </ListItemButton>
      </Tooltip>
      <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)}>
        {LANGS.map((l) => <MenuItem key={l} selected={lang === l} lang={HTML_LANG[l]}
          onClick={() => { langStore.set(l); setAnchor(null); }}>{LANG_NAMES[l]}</MenuItem>)}
      </Menu>
      <Tooltip title={t.theme} placement="right">
        <ListItemButton aria-label={t.theme} aria-pressed={dark} onClick={toggle}>
          {dark ? <LightModeOutlined /> : <DarkModeOutlined />}
          <Typography className="nav-label" sx={{ ml: 2 }}>{t.theme}</Typography>
        </ListItemButton>
      </Tooltip>
    </Stack>
  );
}

function watchNav(notify: () => void) {
  const observer = new MutationObserver(notify);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-nav"] });
  return () => observer.disconnect();
}

export default function SiteHeader({ page, tagline, lang, t, children }: {
  page: SitePage; tagline: string; lang: Lang; t: Text; children?: ReactNode;
}) {
  const [mobile, setMobile] = useState(false);
  const open = useSyncExternalStore(watchNav, () => document.documentElement.dataset.nav === "open", () => false);
  useEffect(() => {
    if (!window.matchMedia) return;
    const desktop = window.matchMedia("(min-width: 900px)");
    const close = () => setMobile(false);
    desktop.addEventListener?.("change", close);
    return () => desktop.removeEventListener?.("change", close);
  }, []);
  useEffect(() => {
    document.documentElement.lang = HTML_LANG[lang];
    // Next can replace the static metadata after the language store has hydrated.
    const title = siteNames[lang] + " — " + (page === "raid" ? "NIKKE Solo Raid border forecasts" : tagline);
    const sync = () => { if (document.title !== title) document.title = title; };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [lang, page, tagline]);
  const toggle = () => {
    const value = open ? "closed" : "open";
    document.documentElement.dataset.nav = value;
    try { localStorage.setItem("site.nav", value); } catch { /* storage disabled */ }
  };
  const links = [
    { page: "raid", href: "/", label: t.navRaid },
    { page: "collection", href: "/tools/collection", label: t.navCollection },
  ];
  const panel = (phone: boolean) => (
    <>
      <Toolbar disableGutters sx={{ px: 1, gap: 1 }}>
        <IconButton aria-label={navigation[lang]} aria-expanded={phone || open}
                    onClick={phone ? () => setMobile(false) : toggle}>
          <ChevronLeft className="nav-label" />
          {!phone && <MenuIcon className="nav-closed" />}
        </IconButton>
        <Typography variant="h6" className="nav-label" sx={{ fontWeight: 700, lineHeight: 1.25, py: 1, overflowWrap: "anywhere" }}>
          {siteNames[lang]}
        </Typography>
      </Toolbar>
      <List component="nav" className="nav-label">
        {links.map((l) => (
          <ListItemButton key={l.page} component="a" href={l.href} selected={page === l.page}
            aria-current={page === l.page ? "page" : undefined}
            sx={{ color: page === l.page ? "primary.main" : "text.primary", minHeight: 48 }}>
            <Typography variant="body2" sx={{ fontWeight: page === l.page ? 700 : 400 }}>{l.label}</Typography>
          </ListItemButton>
        ))}
      </List>
      <Settings lang={lang} t={t} />
    </>
  );
  return (
    <>
      <GlobalStyles styles={{
        "@media (min-width: 900px)": {
          html: { "--nav-width": "56px" },
          'html[data-nav="open"]': { "--nav-width": "272px" },
          body: { paddingLeft: "var(--nav-width)" },
          'html:not([data-nav="open"]) .nav-label, html[data-nav="open"] .nav-closed': { display: "none" },
        },
      }} />
      <Drawer variant="permanent" sx={{ display: { xs: "none", md: "block" },
        "& .MuiDrawer-paper": { width: "var(--nav-width)", overflowX: "hidden" } }}>
        {panel(false)}
      </Drawer>
      <Drawer open={mobile} onClose={() => setMobile(false)}
              slotProps={{ paper: { sx: { width: "min(288px, 90vw)" } } }}>
        {panel(true)}
      </Drawer>
      <AppBar position="sticky" color="inherit" elevation={0}
              sx={{ borderBottom: 1, borderColor: "divider", bgcolor: "background.paper" }}>
        <Toolbar sx={{ gap: 1 }}>
          <IconButton edge="start" aria-label={navigation[lang]} aria-expanded={mobile}
                      sx={{ display: { md: "none" } }} onClick={() => setMobile(true)}><MenuIcon /></IconButton>
          <Typography variant="h6" component="h1" sx={{ fontWeight: 700, lineHeight: 1.2 }}>
            {page === "raid" ? t.navRaid : t.navCollection}
          </Typography>
          {page === "raid" && <Typography variant="note" noWrap sx={{ display: { xs: "none", sm: "block" } }}>{tagline}</Typography>}
        </Toolbar>
        {children}
      </AppBar>
    </>
  );
}
