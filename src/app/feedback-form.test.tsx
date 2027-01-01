// @vitest-environment jsdom
// #133: the footer's feedback dialog. The counter counts characters as players do (code
// points), the text is required, the draft survives closing the page until it is sent, and a
// sent piece of feedback shows "Received, thank you" with the draft gone.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import FeedbackForm, { FEEDBACK_DRAFT, FEEDBACK_MAX_CHARS, detailsLine, type PageDetails } from "./feedback-form";
import { text } from "@/lib/i18n";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const t = text("en");
const health = { ok: true, intake: true, turnstile_site_key: "site-key" };
const details: PageDetails = { season: 44, server: "kr", lang: "en", revision: 12, state: "live" };

let root: Root | null = null;
let host: HTMLElement | null = null;
const realFetch = window.fetch;

async function openForm(h: typeof health | null = health, page = details) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(createElement(FeedbackForm, { open: true, onClose: () => {}, health: h, details: page, t }));
  });
  await act(async () => { await Promise.resolve(); });      // the Turnstile loader's promise
}

const q = <T extends Element = HTMLElement>(sel: string) => document.body.querySelector<T>(sel);
const textarea = () => q<HTMLTextAreaElement>("textarea:not([aria-hidden])")!;
const sendButton = () => [...document.body.querySelectorAll("button")].find((b) => b.textContent === t.feedbackSend)!;

async function type(value: string) {
  const el = textarea();
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
  await act(async () => {
    setter.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

beforeEach(() => {
  localStorage.clear();
  // Turnstile passes at once: the loader uses window.turnstile when it is there
  window.turnstile = {
    render: (_el: HTMLElement, opts: Record<string, unknown>) => { (opts.callback as (tok: string) => void)("tok"); return "w1"; },
    remove: () => {},
  };
});
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  window.fetch = realFetch;
  delete window.turnstile;
});

describe("the feedback dialog (#133)", () => {
  it("counts characters, not UTF-16 units, and flags text over the limit", async () => {
    await openForm();
    expect(q('[role="dialog"] a')).toBeNull();
    expect(q('[data-testid="feedback-count"]')!.textContent).toBe(`0 / ${FEEDBACK_MAX_CHARS}`);
    await type("😀数é");
    expect(q('[data-testid="feedback-count"]')!.textContent).toBe(`3 / ${FEEDBACK_MAX_CHARS}`);
    await type("a".repeat(FEEDBACK_MAX_CHARS + 1));
    expect(q('[data-testid="feedback-count"]')!.textContent).toBe(`${FEEDBACK_MAX_CHARS + 1} / ${FEEDBACK_MAX_CHARS}`);
    expect(sendButton().disabled).toBe(true);
  });

  it("needs text before it can be sent, and whitespace isn't text", async () => {
    await openForm();
    expect(sendButton().disabled).toBe(true);
    await type("   \n ");
    expect(sendButton().disabled).toBe(true);
    await type("The KR line looks off");
    expect(sendButton().disabled).toBe(false);
  });

  it("keeps the draft in localStorage and brings it back the next time it opens", async () => {
    localStorage.setItem(FEEDBACK_DRAFT, JSON.stringify({ types: ["idea", "bogus"], text: "half-written" }));
    await openForm();
    expect(textarea().value).toBe("half-written");
    expect(q('[data-type="idea"]')!.getAttribute("aria-pressed")).toBe("true");
    expect(q('[data-type="numbers"]')!.getAttribute("aria-pressed")).toBe("false");
    await type("half-written, now more");
    expect(JSON.parse(localStorage.getItem(FEEDBACK_DRAFT)!)).toEqual({ types: ["idea"], text: "half-written, now more" });
  });

  it("sends the text, the types and the page details, then says it was received and drops the draft", async () => {
    const fetch = vi.fn(async () => Response.json({ id: "x" }, { status: 201 }));
    window.fetch = fetch as unknown as typeof window.fetch;
    await openForm();
    await act(async () => { q<HTMLElement>('[data-type="display"]')!.click(); });
    await act(async () => { q<HTMLElement>('[data-type="numbers"]')!.click(); });
    await type("Chart overlaps the table");
    await act(async () => { sendButton().click(); });
    expect(fetch).toHaveBeenCalledOnce();
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/feedback");
    expect(JSON.parse(init.body as string)).toEqual({
      types: ["numbers", "display"], text: "Chart overlaps the table", season: 44, server: "kr", lang: "en",
      revision: 12, state: "live", turnstile_token: "tok",
    });
    expect(document.body.textContent).toContain(t.feedbackSent);
    expect(localStorage.getItem(FEEDBACK_DRAFT)).toBeNull();
  });

  it("keeps the draft and says why when the send is refused", async () => {
    window.fetch = vi.fn(async () => Response.json({ error: "rate_limited" }, { status: 429 })) as unknown as typeof window.fetch;
    await openForm();
    await type("Something");
    await act(async () => { sendButton().click(); });
    expect(document.body.textContent).toContain(t.feedbackErrors.rate_limited);
    expect(JSON.parse(localStorage.getItem(FEEDBACK_DRAFT)!).text).toBe("Something");
  });

  it("shows raid details and has no external link when intake is off", async () => {
    expect(detailsLine(details, t)).toBe("S44 · KR · English · revision 12 · Live");
    expect(detailsLine({ ...details, season: null, revision: null, state: null }, t)).toBe("KR · English");
    await openForm({ ok: true, intake: false, turnstile_site_key: "" });
    expect(document.body.textContent).toContain(t.feedbackUnavailable);
    expect(q("textarea")).toBeNull();
    expect(q('[role="dialog"] a')).toBeNull();
  });

  it("includes the visible collection line and newline in the limit and request, leaving the raid draft alone", async () => {
    const collectionLine = "[collection] SR item 5/0 -> 15, kits 424/436/293";
    const raidDraft = JSON.stringify({ types: ["idea"], text: "raid draft" });
    localStorage.setItem(FEEDBACK_DRAFT, raidDraft);
    const fetch = vi.fn(async () => Response.json({ id: "ok" }, { status: 201 }));
    window.fetch = fetch as unknown as typeof window.fetch;
    await openForm(health, { ...details, collectionLine, season: null, revision: null, state: null });
    expect(textarea().value).toBe("");
    expect(q('[data-type="idea"]')!.getAttribute("aria-pressed")).toBe("false");
    expect(sendButton().disabled).toBe(true);
    expect(q('[data-testid="feedback-details"]')!.textContent).toBe(collectionLine);
    const max = "数".repeat(FEEDBACK_MAX_CHARS - collectionLine.length - 2) + "😀";
    await type(max + "x");
    expect(q('[data-testid="feedback-count"]')!.textContent).toBe("1501 / 1500");
    expect(sendButton().disabled).toBe(true);
    await type(max);
    expect(q('[data-testid="feedback-count"]')!.textContent).toBe("1500 / 1500");
    expect(JSON.parse(localStorage.getItem(FEEDBACK_DRAFT + ".collection")!).text).toBe(max);
    expect(sendButton().disabled).toBe(false);
    await act(async () => { sendButton().click(); });
    const [, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(init.body as string)).toEqual({
      types: [], text: collectionLine + "\n" + max, season: null, server: "kr", lang: "en",
      revision: null, state: null, turnstile_token: "tok",
    });
    expect(localStorage.getItem(FEEDBACK_DRAFT + ".collection")).toBeNull();
    expect(localStorage.getItem(FEEDBACK_DRAFT)).toBe(raidDraft);
  });
});
