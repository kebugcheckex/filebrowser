import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { files as api } from "@/api";
import { UPLOAD_ABORTED } from "@/api/tus";
import { useNotificationStore } from "@/stores/notifications";
import {
  abortUploads,
  enqueue,
  UPLOADS_LIMIT,
  useUploadStore,
} from "@/stores/upload";

vi.mock("@/api", () => ({ files: { post: vi.fn() } }));

interface Call {
  path: string;
  content: unknown;
  overwrite: boolean;
  onupload?: (event: { loaded: number }) => void;
  signal?: AbortSignal;
  resolve: () => void;
  reject: (error: Error) => void;
}

let calls: Call[];

const file = (name: string, size = 10) =>
  new File(["x".repeat(size)], name, { type: "text/plain" });

const request = (name: string, overrides: Partial<UploadRequest> = {}) => ({
  path: `/files/${name}`,
  name,
  file: file(name),
  overwrite: false,
  type: "text" as ResourceType,
  ...overrides,
});

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  calls = [];
  vi.mocked(api.post).mockImplementation(
    (path, content, overwrite = false, onupload, signal) =>
      new Promise<string>((resolve, reject) => {
        calls.push({
          path,
          content,
          overwrite,
          onupload,
          signal,
          resolve: () => resolve(""),
          reject,
        });
        signal?.addEventListener("abort", () =>
          reject(new Error(UPLOAD_ABORTED))
        );
      })
  );
});

afterEach(() => {
  abortUploads();
  useNotificationStore.getState().dismiss();
  vi.restoreAllMocks();
});

describe("the upload queue", () => {
  it(`sends ${UPLOADS_LIMIT} uploads at a time and reports when all are done`, async () => {
    const finished = useUploadStore.getState().finished;
    const unload = vi.spyOn(window, "addEventListener");
    enqueue(Array.from({ length: 7 }, (_, i) => request(`f${i}.txt`)));

    expect(calls.map((call) => call.path)).toEqual(
      Array.from({ length: UPLOADS_LIMIT }, (_, i) => `/files/f${i}.txt`)
    );
    expect(unload).toHaveBeenCalledWith("beforeunload", expect.any(Function));
    expect(useUploadStore.getState()).toMatchObject({
      pending: 7,
      totalBytes: 70,
      sentBytes: 0,
    });
    expect(useUploadStore.getState().active).toHaveLength(UPLOADS_LIMIT);

    calls[0].onupload?.({ loaded: 4 });
    calls[1].resolve();
    await flush();

    // The next one starts, and the progress counts the finished file whole.
    expect(calls).toHaveLength(UPLOADS_LIMIT + 1);
    expect(useUploadStore.getState()).toMatchObject({
      pending: 6,
      sentBytes: 14,
    });

    for (const call of calls) call.resolve();
    await flush();
    for (const call of calls) call.resolve();
    await flush();

    expect(calls).toHaveLength(7);
    expect(useUploadStore.getState()).toMatchObject({
      pending: 0,
      active: [],
      totalBytes: 0,
      finished: finished + 1,
    });
  });

  it("creates folders with an empty post and keeps the overwrite choice", () => {
    enqueue([
      request("dir", { path: "/files/dir/", file: null, type: "dir" }),
      request("dir/a.txt", { overwrite: true }),
    ]);

    expect(calls[0]).toMatchObject({
      path: "/files/dir/",
      content: "",
      overwrite: false,
    });
    expect(calls[1]).toMatchObject({
      path: "/files/dir/a.txt",
      overwrite: true,
    });
    expect(calls[1].content).toBeInstanceOf(File);
  });

  it("names the file that failed and goes on with the others", async () => {
    enqueue([request("a.txt"), request("b.txt")]);

    calls[0].reject(new Error("409 Conflict"));
    await flush();

    expect(useNotificationStore.getState().current?.message).toBe(
      "a.txt: 409 Conflict"
    );
    expect(useUploadStore.getState().pending).toBe(1);
  });

  it("aborts the uploads in progress and drops the waiting ones", async () => {
    const finished = useUploadStore.getState().finished;
    enqueue(Array.from({ length: 8 }, (_, i) => request(`f${i}.txt`)));

    abortUploads();
    await flush();

    expect(calls.every((call) => call.signal?.aborted)).toBe(true);
    expect(calls).toHaveLength(UPLOADS_LIMIT);
    expect(useUploadStore.getState()).toMatchObject({
      pending: 0,
      finished: finished + 1,
    });
    // An abort is not an error.
    expect(useNotificationStore.getState().current).toBeNull();

    // A new batch starts from scratch.
    enqueue([request("next.txt")]);
    expect(calls).toHaveLength(UPLOADS_LIMIT + 1);
    expect(calls[UPLOADS_LIMIT].signal?.aborted).toBe(false);
    expect(useUploadStore.getState()).toMatchObject({
      pending: 1,
      totalBytes: 10,
    });
  });
});
