import { create } from "zustand";
import { files as api } from "@/api";
import { UPLOAD_ABORTED } from "@/api/tus";
import { showError } from "@/stores/notifications";

// The React counterpart of frontend/src/stores/upload.ts: a queue that sends
// at most UPLOADS_LIMIT uploads at a time. The queue itself lives in this
// module, and the store holds a snapshot of it for the progress panel, taken
// every SYNC_INTERVAL ms so fast progress events do not rerender each time.

// TODO: make this into a user setting
export const UPLOADS_LIMIT = 5;
const SYNC_INTERVAL = 250;

export interface ActiveUpload {
  id: number;
  name: string;
  type: ResourceType;
  totalBytes: number;
  sentBytes: number;
}

interface UploadState {
  /** The uploads being sent. */
  active: ActiveUpload[];
  /** The uploads not finished yet, sent or waiting. */
  pending: number;
  totalBytes: number;
  sentBytes: number;
  /** A smoothed upload rate in bytes per second, 0 until it is known. */
  speed: number;
  /**
   * Counts the batches that ended, completed or aborted, so a listing knows
   * when to reload.
   */
  finished: number;
}

export const useUploadStore = create<UploadState>()(() => ({
  active: [],
  pending: 0,
  totalBytes: 0,
  sentBytes: 0,
  speed: 0,
  finished: 0,
}));

interface Job extends UploadRequest {
  id: number;
  totalBytes: number;
  sentBytes: number;
}

/** The uploads queued since the queue was last empty. */
interface Batch {
  jobs: Job[];
  next: number;
  running: Set<Job>;
  doneBytes: number;
  controller: AbortController;
  timer: number;
  /** When sync last ran, and the sent bytes it saw. */
  syncedAt: number;
  syncedBytes: number;
  speed: number;
}

let batch: Batch | null = null;
let nextId = 1;

const beforeUnload = (event: Event) => {
  event.preventDefault();
};

/** Queues uploads. Each one reports its own error. */
export function enqueue(requests: UploadRequest[]) {
  if (requests.length === 0) return;
  if (batch === null) {
    window.addEventListener("beforeunload", beforeUnload);
    batch = {
      jobs: [],
      next: 0,
      running: new Set(),
      doneBytes: 0,
      controller: new AbortController(),
      timer: window.setInterval(sync, SYNC_INTERVAL),
      syncedAt: performance.now(),
      syncedBytes: 0,
      speed: 0,
    };
  }
  for (const request of requests) {
    batch.jobs.push({
      ...request,
      id: nextId++,
      totalBytes: request.file?.size || 1,
      sentBytes: 0,
    });
  }
  pump(batch);
}

/** Stops the uploads being sent and drops the ones waiting. */
export function abortUploads() {
  if (batch === null) return;
  batch.controller.abort();
  end();
}

function pump(current: Batch) {
  while (
    current.running.size < UPLOADS_LIMIT &&
    current.next < current.jobs.length
  ) {
    void send(current, current.jobs[current.next++]);
  }
  if (current.running.size === 0) {
    end();
  } else {
    sync();
  }
}

async function send(current: Batch, job: Job) {
  current.running.add(job);
  const { signal } = current.controller;
  try {
    if (job.type === "dir") {
      await api.post(job.path, "", false, undefined, signal);
    } else {
      const onUpload = (event: { loaded: number }) => {
        job.sentBytes = event.loaded;
      };
      await api.post(job.path, job.file!, job.overwrite, onUpload, signal);
    }
  } catch (error) {
    if (!(error instanceof Error && error.message === UPLOAD_ABORTED)) {
      const message = error instanceof Error ? error.message : String(error);
      showError(new Error(`${job.name}: ${message}`));
    }
  }
  // An aborted batch has already ended.
  if (batch !== current) return;

  current.running.delete(job);
  current.doneBytes += job.totalBytes;
  job.sentBytes = job.totalBytes;
  job.file = null;
  pump(current);
}

function sync() {
  if (batch === null) return;
  const running = [...batch.running];
  const sentBytes =
    batch.doneBytes + running.reduce((sum, job) => sum + job.sentBytes, 0);
  const now = performance.now();
  const elapsed = (now - batch.syncedAt) / 1000;
  if (elapsed > 0 && sentBytes > batch.syncedBytes) {
    const current = (sentBytes - batch.syncedBytes) / elapsed;
    batch.speed =
      batch.speed === 0 ? current : batch.speed * 0.8 + current * 0.2;
  }
  batch.syncedAt = now;
  batch.syncedBytes = sentBytes;
  useUploadStore.setState({
    active: running.map(({ id, name, type, totalBytes, sentBytes }) => ({
      id,
      name,
      type,
      totalBytes,
      sentBytes,
    })),
    pending: batch.jobs.length - batch.next + running.length,
    totalBytes: batch.jobs.reduce((sum, job) => sum + job.totalBytes, 0),
    sentBytes,
    speed: batch.speed,
  });
}

function end() {
  if (batch === null) return;
  window.clearInterval(batch.timer);
  window.removeEventListener("beforeunload", beforeUnload);
  batch = null;
  useUploadStore.setState((state) => ({
    active: [],
    pending: 0,
    totalBytes: 0,
    sentBytes: 0,
    speed: 0,
    finished: state.finished + 1,
  }));
}
