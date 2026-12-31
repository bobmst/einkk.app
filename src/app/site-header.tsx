"use client";
// What every page shares: the sidebar (the site's name, its pages, language and theme) and the bar on
// top with the page's name. On a computer the sidebar opens and closes and is remembered (src/lib/nav.ts);
// closed, it keeps the language and theme icons. On a phone it slides over the page, and the bar has the icons.
import { useEffect, useState, useSyncExternalStore, type MouseEvent, type ReactNode } from "react";
import AppBar from "@mui/material/AppBar";
import Box from "@mui/material/Box";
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
import ScienceOutlined from "@mui/icons-material/ScienceOutlined";
import ShowChartRounded from "@mui/icons-material/ShowChartRounded";
import Inventory2Outlined from "@mui/icons-material/Inventory2Outlined";
import ChevronLeft from "@mui/icons-material/ChevronLeft";
import DarkModeOutlined from "@mui/icons-material/DarkModeOutlined";
import LightModeOutlined from "@mui/icons-material/LightModeOutlined";
import MenuIcon from "@mui/icons-material/Menu";
import TranslateOutlined from "@mui/icons-material/TranslateOutlined";
import { HTML_LANG, LANG_NAMES, LANGS, langStore, text, type Lang, type Text } from "@/lib/i18n";
import { navStore } from "@/lib/nav";
import { chooseMode } from "@/lib/theme-storage";

/** One of the sidebar's settings: an icon with its name, or the icon alone in the phone's top bar. */
function Setting({ compact, label, icon, name, onClick, ...aria }: {
  compact?: boolean; label: string; icon: ReactNode; name: string; onClick: (e: MouseEvent<HTMLElement>) => void;
  "aria-haspopup"?: "menu"; "aria-expanded"?: boolean; "aria-pressed"?: boolean;
}) {
  return (
    <Tooltip title={label} placement={compact ? "bottom" : "right"}>
      {compact ? <IconButton aria-label={label} onClick={onClick} {...aria}>{icon}</IconButton> : (
        <ListItemButton aria-label={label} onClick={onClick} sx={{ minHeight: 44, px: 1.25, borderRadius: 1, color: "text.secondary", "& svg": { fontSize: 20 } }} {...aria}>
          {icon}
          <Typography variant="body2" className="nav-label" sx={{ ml: 1.5 }}>{name}</Typography>
        </ListItemButton>
      )}
    </Tooltip>
  );
}

function LanguageSetting({ lang, t, compact }: { lang: Lang; t: Text; compact?: boolean }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return (
    <>
      <Setting compact={compact} label={t.language} name={LANG_NAMES[lang]} icon={<TranslateOutlined />}
               aria-haspopup="menu" aria-expanded={anchor !== null} onClick={(e) => setAnchor(e.currentTarget)} />
      <Menu anchorEl={anchor} open={anchor !== null} onClose={() => setAnchor(null)}>
        {LANGS.map((l) => (
          <MenuItem key={l} selected={lang === l} lang={HTML_LANG[l]}
                    onClick={() => { langStore.set(l); setAnchor(null); }}>{LANG_NAMES[l]}</MenuItem>
        ))}
      </Menu>
    </>
  );
}

function ThemeSetting({ t, compact }: { t: Text; compact?: boolean }) {
  const { mode, systemMode, setMode } = useColorScheme();
  const dark = (mode === "system" ? systemMode : mode) === "dark";
  // both icons, and the CSS shows one: the theme isn't known to React before hydration
  const icon = (
    <>
      <DarkModeOutlined sx={(theme) => theme.applyStyles("dark", { display: "none" })} />
      <LightModeOutlined sx={(theme) => ({ display: "none", ...theme.applyStyles("dark", { display: "block" }) })} />
    </>
  );
  return (
    <Setting compact={compact} label={t.theme} name={t.theme} icon={icon} aria-pressed={dark} onClick={() => {
      const next = dark ? "light" : "dark";
      chooseMode(next);                                   // the one write this tab makes (#62)
      setMode(next);
    }} />
  );
}

/** The same in every language: what players and search engines know the page by. */
const RAID_TITLE = text("en").tagline;

export type SitePage = "raid" | "collection";

export default function SiteHeader({ page, tagline, lang, t, children }: {
  page: SitePage; tagline: string; lang: Lang; t: Text; children?: ReactNode;
}) {
  const [phoneOpen, setPhoneOpen] = useState(false);
  const open = useSyncExternalStore(navStore.subscribe, navStore.get, navStore.server);
  useEffect(() => {
    document.documentElement.lang = HTML_LANG[lang];
  }, [lang]);
  // a phone turned on its side can be as wide as a computer: the sidebar over the page has no place there
  useEffect(() => {
    const wide = window.matchMedia?.("(min-width: 900px)");
    const close = () => setPhoneOpen(false);
    wide?.addEventListener("change", close);
    return () => wide?.removeEventListener("change", close);
  }, []);
  const links = [
    { page: "raid", href: "/", icon: ShowChartRounded, label: t.navRaid },
    { page: "collection", href: "/tools/collection", icon: Inventory2Outlined, label: t.navCollection },
  ];
  const panel = (phone: boolean) => (
    <>
      <Toolbar disableGutters sx={{ px: 1, gap: 0.5 }}>
        <Stack className="nav-label" direction="row" spacing={1} sx={{ flex: 1, alignItems: "center", pl: 0.5, py: 1.5 }}>
          <Box sx={{ display: "grid", placeItems: "center", flexShrink: 0, width: 28, height: 28,
                     bgcolor: "action.selected", color: "primary.main", borderRadius: 1 }}>
            <ScienceOutlined fontSize="small" />
          </Box>
          <Typography variant="body2" component="p" sx={{ fontWeight: 700, lineHeight: 1.4, textWrap: "balance", overflowWrap: "anywhere" }}>
            {t.siteName}
          </Typography>
        </Stack>
        <IconButton aria-label={t.navigation} aria-expanded={phone || open}
                    onClick={() => (phone ? setPhoneOpen(false) : navStore.set(!open))}>
          <ChevronLeft className="nav-label" />
          {!phone && <MenuIcon className="nav-closed" />}
        </IconButton>
      </Toolbar>
      <List component="nav" className="nav-label" sx={{ px: 1 }}>
        {links.map((l) => (
          <ListItemButton key={l.page} component="a" href={l.href} selected={page === l.page}
                          aria-current={page === l.page ? "page" : undefined}
                          sx={{ minHeight: 44, px: 1.25, mb: 0.5, gap: 1.5, borderRadius: 1, color: "text.secondary",
                                "&.Mui-selected": { color: "primary.main", boxShadow: "inset 3px 0 var(--mui-palette-primary-main)" } }}>
            <l.icon fontSize="small" />
            <Typography variant="body2" sx={{ fontWeight: page === l.page ? 700 : 400 }}>{l.label}</Typography>
          </ListItemButton>
        ))}
      </List>
      <Box sx={{ mt: "auto", borderTop: 1, borderColor: "divider", py: 1, mx: 1 }}>
        <LanguageSetting lang={lang} t={t} />
        <ThemeSetting t={t} />
      </Box>
    </>
  );
  return (
    <>
      {/* React puts it in the head and keeps it in the player's language. Not in the pages' metadata:
          Next would set that one, in English, over it */}
      <title>{`${t.siteName} — ${page === "raid" ? RAID_TITLE : tagline}`}</title>
      <GlobalStyles styles={{
        "@media (min-width: 900px)": {
          html: { "--nav-width": "56px" },
          'html[data-nav="open"]': { "--nav-width": "224px" },
          body: { paddingLeft: "var(--nav-width)" },
          'html:not([data-nav="open"]) .nav-label, html[data-nav="open"] .nav-closed': { display: "none" },
        },
      }} />
      <Drawer variant="permanent" sx={{ display: { xs: "none", md: "block" },
        "& .MuiDrawer-paper": { width: "var(--nav-width)", overflowX: "hidden" } }}>
        {panel(false)}
      </Drawer>
      <Drawer open={phoneOpen} onClose={() => setPhoneOpen(false)}
              slotProps={{ paper: { sx: { width: "min(288px, 90vw)" } } }}>
        {panel(true)}
      </Drawer>
      <AppBar position="sticky" color="inherit" elevation={0}
              sx={{ borderBottom: 1, borderColor: "divider", bgcolor: "background.paper",
                    ...(page === "collection" && { "@media (min-width: 900px)": {
                      position: "static", bgcolor: "transparent", borderBottom: 0, maxWidth: 1240, mx: "auto",
                      "& h1": { typography: "h1" },
                    } }) }}>
        <Toolbar sx={{ gap: 1 }}>
          <IconButton edge="start" aria-label={t.navigation} aria-expanded={phoneOpen}
                      sx={{ display: { md: "none" } }} onClick={() => setPhoneOpen(true)}><MenuIcon /></IconButton>
          <Typography variant="h6" component="h1" sx={{ fontWeight: 700, lineHeight: 1.2 }}>
            {page === "raid" ? t.navRaid : t.navCollection}
          </Typography>
          {page === "raid" && <Typography variant="note" noWrap sx={{ display: { xs: "none", sm: "block" } }}>{tagline}</Typography>}
          <Box sx={{ display: { xs: "flex", md: "none" }, ml: "auto", mr: -1 }}>
            <LanguageSetting compact lang={lang} t={t} />
            <ThemeSetting compact t={t} />
          </Box>
        </Toolbar>
        {children}
      </AppBar>
    </>
  );
}
