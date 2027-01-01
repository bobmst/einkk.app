// The planner off the page's main thread: on a slow phone one plan takes over 100 ms.
import { work, type Request } from "./plan";

self.onmessage = ({ data }: MessageEvent<{ id: number; request: Request }>) => {
  self.postMessage({ id: data.id, work: work(data.request) });
};
