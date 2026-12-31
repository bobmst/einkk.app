// Whether the sidebar is open on a computer. The answer is an attribute of <html>, so that the page
// has its final width at the first paint: a script in the layout sets it before anything is drawn,
// and the CSS (src/app/site-header.tsx) and the store below both read it. Without it, it is open.
const KEY = "site.nav";

/** Run in the page before its first paint (src/app/layout.tsx). */
export const NAV_SCRIPT = `try{if(localStorage.getItem("${KEY}")==="closed")document.documentElement.dataset.nav="closed"}catch{}`;

const listeners = new Set<() => void>();
export const navStore = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
  get: () => document.documentElement.dataset.nav !== "closed",
  server: () => true,
  set(open: boolean) {
    const value = open ? "open" : "closed";
    document.documentElement.dataset.nav = value;
    try {
      localStorage.setItem(KEY, value);
    } catch {}
    listeners.forEach((listener) => listener());
  },
};
