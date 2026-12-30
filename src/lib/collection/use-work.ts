"use client";
// The answer to the latest request, worked out in ./worker.ts. Until it arrives the last answer
// stays, with the request it is for, so nothing on the page mixes two inputs.
import { startTransition, useEffect, useRef, useState } from "react";
import { work, type Request, type Work } from "./plan";

export interface Answer { request: Request; work: Work }

export function useWork(request: Request, first: Answer): Answer {
  const [answer, setAnswer] = useState(first);
  const worker = useRef<Worker | null>(null);
  const latest = useRef({ id: 0, request });

  useEffect(() => {
    // without workers (a test, a locked-down browser) the page works it out itself
    if (typeof Worker === "undefined") return;
    const w = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    w.onmessage = ({ data }: MessageEvent<{ id: number; work: Work }>) => {
      if (data.id !== latest.current.id) return;
      const { request: asked } = latest.current;
      startTransition(() => setAnswer({ request: asked, work: data.work }));     // typing goes first
    };
    w.onerror = () => {
      worker.current = null;
      const { request: asked } = latest.current;
      setAnswer({ request: asked, work: work(asked) });
    };
    worker.current = w;
    return () => {
      worker.current = null;
      w.terminate();
    };
  }, []);

  useEffect(() => {
    const id = latest.current.id + 1;
    latest.current = { id, request };
    if (worker.current) worker.current.postMessage({ id, request });
    else setAnswer({ request, work: work(request) });
  }, [request]);

  return answer;
}
