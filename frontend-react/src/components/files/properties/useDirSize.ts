import { useCallback, useEffect, useRef, useState } from "react";
import { files as api } from "@/api";
import { StatusError } from "@/api/utils";

/** How many folders are walked at once, as the server allows per user. */
const MAX_WALKS = 2;
/** How long to wait before the one retry of a walk the server turned away. */
const RETRY_MS = 1000;

interface Walk {
  totals?: DirSize;
  /** "partial" means the totals are a lower bound. */
  state: "running" | "done" | "partial" | "failed";
}

export interface DirSizeResult {
  /** The totals of the folders that have reported, summed. */
  totals?: DirSize;
  running: boolean;
  /** The totals are a lower bound: stopped, timed out, or cut off. */
  partial: boolean;
  /** The server stopped a walk at its time limit. */
  timedOut: boolean;
  /** A folder could not be walked at all. */
  failed: boolean;
  stop: () => void;
  restart: () => void;
}

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      resolve();
    });
  });

/**
 * Adds up the folders at `urls` (`/files/...` URLs) through the server's
 * size walk, as the totals stream in. The walks start at once, at most two
 * at a time, and stop when the component unmounts or `stop` is called.
 */
export default function useDirSize(urls: string[]): DirSizeResult {
  const key = JSON.stringify(urls);
  const [generation, setGeneration] = useState(0);
  const run = `${generation}:${key}`;
  // The walks of the current run, keyed by URL. An entry is set only once
  // the walk reports, and the run tells stale entries apart.
  const [walks, setWalks] = useState<{
    run: string;
    byUrl: Record<string, Walk>;
  }>({ run, byUrl: {} });
  const [stopped, setStopped] = useState(false);
  const controller = useRef<AbortController | null>(null);

  useEffect(() => {
    const queue = JSON.parse(key) as string[];
    if (queue.length === 0) return;
    const abort = new AbortController();
    controller.current = abort;
    const { signal } = abort;
    const set = (url: string, walk: Walk) =>
      setWalks((prev) => ({
        run,
        byUrl: { ...(prev.run === run ? prev.byUrl : {}), [url]: walk },
      }));

    const walkOne = async (url: string, retry: boolean) => {
      let totals: DirSize | undefined;
      try {
        const last = await api.dirSize(url, signal, (progress) => {
          totals = progress;
          set(url, { totals, state: "running" });
        });
        const complete = last?.done === true && !last.timedOut;
        set(url, { totals: last, state: complete ? "done" : "partial" });
      } catch (e) {
        if (signal.aborted) return;
        if (retry && e instanceof StatusError && e.status === 429) {
          await sleep(RETRY_MS, signal);
          if (!signal.aborted) await walkOne(url, false);
          return;
        }
        set(url, { totals, state: totals ? "partial" : "failed" });
      }
    };
    const worker = async () => {
      for (let url = queue.shift(); url !== undefined; url = queue.shift()) {
        if (signal.aborted) return;
        await walkOne(url, true);
      }
    };
    for (let i = 0; i < MAX_WALKS; i++) void worker();
    return () => abort.abort();
  }, [key, run]);

  const stop = useCallback(() => {
    controller.current?.abort();
    setStopped(true);
  }, []);
  const restart = useCallback(() => {
    setStopped(false);
    setGeneration((value) => value + 1);
  }, []);

  const byUrl = walks.run === run ? walks.byUrl : {};
  let totals: DirSize | undefined;
  let running = false;
  let partial = false;
  let timedOut = false;
  let failed = false;
  let sizeOnDiskKnown = true;
  for (const url of urls) {
    const walk = byUrl[url];
    const state = walk?.state ?? "running";
    if (state === "running") {
      if (stopped) partial = true;
      else running = true;
    }
    if (state === "partial") partial = true;
    if (state === "failed") failed = true;
    if (walk?.totals?.timedOut) timedOut = true;
    const t = walk?.totals;
    if (t === undefined) continue;
    if (t.sizeOnDisk === undefined) sizeOnDiskKnown = false;
    totals = {
      files: (totals?.files ?? 0) + t.files,
      dirs: (totals?.dirs ?? 0) + t.dirs,
      size: (totals?.size ?? 0) + t.size,
      sizeOnDisk: (totals?.sizeOnDisk ?? 0) + (t.sizeOnDisk ?? 0),
      errors: (totals?.errors ?? 0) + (t.errors ?? 0),
      approx: totals?.approx === true || t.approx === true,
    };
  }
  if (totals !== undefined && !sizeOnDiskKnown) {
    totals.sizeOnDisk = undefined;
  }
  return { totals, running, partial, timedOut, failed, stop, restart };
}
