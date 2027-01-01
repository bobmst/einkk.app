"use client";
// What every page shares: the sidebar (the site's name, its pages, language and theme) and the bar on
// top with the page's name. On a computer the sidebar opens and closes and is remembered (src/lib/nav.ts);
// closed, it keeps the language and theme icons. On a phone it slides over the page, and the bar has the icons.
import { useEffect, useState, useSyncExternalStore, type MouseEvent, type ReactNode } from "react";
import AppBar from "@mui/material/AppBar";
import Avatar from "@mui/material/Avatar";
import Box from "@mui/material/Box";
import Drawer from "@mui/material/Drawer";
import GlobalStyles from "@mui/material/GlobalStyles";
import IconButton from "@mui/material/IconButton";
import List from "@mui/material/List";
import ListItemButton from "@mui/material/ListItemButton";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import SvgIcon from "@mui/material/SvgIcon";
import Toolbar from "@mui/material/Toolbar";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { useColorScheme } from "@mui/material/styles";
import Close from "@mui/icons-material/Close";
import ExpandMore from "@mui/icons-material/ExpandMore";
import DarkModeOutlined from "@mui/icons-material/DarkModeOutlined";
import LightModeOutlined from "@mui/icons-material/LightModeOutlined";
import MenuIcon from "@mui/icons-material/Menu";
import TranslateOutlined from "@mui/icons-material/TranslateOutlined";
import { HTML_LANG, LANG_NAMES, LANGS, langStore, text, type Lang, type Text } from "@/lib/i18n";
import { navStore } from "@/lib/nav";
import { chooseMode } from "@/lib/theme-storage";

// Thin, unfilled outlines keep the two page links and the panel control visually related.
function NavIcon({ name }: { name: SitePage | "panel" | "support" }) {
  return (
    <SvgIcon fontSize="small" sx={{ fill: "none", stroke: "currentColor", strokeWidth: 1.7, strokeLinejoin: "round", strokeLinecap: "round" }}>
      {name === "panel" ? (
        <><rect x="3" y="4" width="18" height="16" rx="3" /><path d="M9 4v16" /></>
      ) : name === "support" ? (
        <>
          <path d="M3 5h14v8a6 6 0 0 1-6 6H9a6 6 0 0 1-6-6ZM17 7h1.5a3.5 3.5 0 0 1 0 7H17" />
          <path fill="currentColor" stroke="none" d="M10 15 6.8 12A2.1 2.1 0 0 1 10 9.2 2.1 2.1 0 0 1 13.2 12Z" />
        </>
      ) : name === "raid" ? (
        <path d="M3 4v15a1 1 0 0 0 1 1h17M6.5 14l4.5-5 4 3 5.5-7" />
      ) : (
        <path d="M12 2.5 21 7.5v9l-9 5-9-5v-9zM3 7.5l9 5 9-5M12 12.5v9M7.5 5l9 5" />
      )}
    </SvgIcon>
  );
}

/** One of the sidebar's settings: an icon with its name, or the icon alone. */
function Setting({ compact, label, icon, name, onClick, ...aria }: {
  compact?: boolean; label: string; icon: ReactNode; name?: string; onClick: (e: MouseEvent<HTMLElement>) => void;
  "aria-haspopup"?: "menu"; "aria-expanded"?: boolean; "aria-pressed"?: boolean;
}) {
  return (
    <Tooltip title={label} placement={compact ? "bottom" : "right"}>
      {compact || !name ? (
        <IconButton aria-label={label} onClick={onClick} {...aria}
                    sx={compact ? {} : { width: 44, height: 44, "& svg": { fontSize: 20 } }}>{icon}</IconButton>
      ) : (
        <ListItemButton aria-label={label} onClick={onClick} {...aria}
                        sx={{ minHeight: 44, px: 1.25, borderRadius: 0.6, color: "text.secondary", "& svg": { fontSize: 20 } }}>
          {icon}
          <Typography variant="body2" className="nav-label" sx={{ ml: 1 }}>{name}</Typography>
          <ExpandMore className="nav-label" sx={{ ml: 0.5 }} />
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
    <Setting compact={compact} label={t.theme} icon={icon} aria-pressed={dark} onClick={() => {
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
  const links: { page: SitePage; href: string; label: string }[] = [
    { page: "raid", href: "/", label: t.navRaid },
    { page: "collection", href: "/tools/collection", label: t.navCollection },
  ];
  const panel = (phone: boolean) => (
    <>
      <Toolbar disableGutters sx={{ px: 1 }}>
        <Stack className="nav-label" direction="row" spacing={1} sx={{ flex: 1, alignItems: "center", pl: 0.75, py: 1.25 }}>
          <Avatar src="/apple-icon.png" alt="" sx={{ width: 30, height: 30 }} />
          <Typography variant="body2" component="p" sx={{ fontWeight: 700, lineHeight: 1.4, textWrap: "balance", overflowWrap: "anywhere" }}>
            {t.siteName}
          </Typography>
        </Stack>
        <IconButton aria-label={t.navigation} aria-expanded={phone || open} sx={{ width: 40, height: 40 }}
                    onClick={() => (phone ? setPhoneOpen(false) : navStore.set(!open))}>
          {phone ? <Close fontSize="small" /> : <NavIcon name="panel" />}
        </IconButton>
      </Toolbar>
      <List component="nav" className="nav-label" sx={{ px: 1.25 }}>
        {links.map((l) => (
          <ListItemButton key={l.page} component="a" href={l.href}
                          aria-current={page === l.page ? "page" : undefined}
                          sx={{ minHeight: 44, px: 1.25, gap: 1.5, borderRadius: 0.6, color: "text.secondary",
                                '&[aria-current="page"]': { color: "text.primary", "& svg": { color: "primary.main" } } }}>
            <NavIcon name={l.page} />
            <Typography variant="body2" sx={{ fontWeight: page === l.page ? 700 : 400 }}>{l.label}</Typography>
          </ListItemButton>
        ))}
      </List>
      <Box sx={{ mt: "auto" }}>
        {(phone || open) && (
          <ListItemButton component="a" href="https://ko-fi.com/bobmst" target="_blank" rel="noopener"
                          sx={{ minHeight: 44, mx: 1.25, px: 1.25, gap: 1.5, borderRadius: 0.6, color: "text.secondary" }}>
            <NavIcon name="support" />
            <Typography variant="body2">{t.support}</Typography>
          </ListItemButton>
        )}
        <Box className="nav-settings" sx={{ display: "flex", alignItems: "center", px: 1.25, pb: 1.25 }}>
          <LanguageSetting lang={lang} t={t} />
          <ThemeSetting t={t} />
        </Box>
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
          'html:not([data-nav="open"]) .nav-label': { display: "none" },
          'html:not([data-nav="open"]) .nav-settings': { flexDirection: "column", paddingInline: 0 },
        },
      }} />
      <Drawer variant="permanent" sx={{ display: { xs: "none", md: "block" },
        "& .MuiDrawer-paper": { width: "var(--nav-width)", overflowX: "hidden", bgcolor: "background.default" } }}>
        {panel(false)}
      </Drawer>
      <Drawer open={phoneOpen} onClose={() => setPhoneOpen(false)}
              slotProps={{ paper: { sx: { width: "min(272px, 90vw)", backgroundImage: "none" } } }}>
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
