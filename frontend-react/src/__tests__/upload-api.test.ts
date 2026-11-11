import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { files as api } from "@/api";
import { computeRetryDelays, upload, UPLOAD_ABORTED } from "@/api/tus";
import { useAuthStore } from "@/stores/auth";
import { FakeXHR } from "@/test/xhr";

// A server started with --baseURL /fb.
vi.hoisted(() => {
  Object.assign(window.FileBrowser, {
    BaseURL: "/fb",
    UIBaseURL: "/fb/v2",
    StaticURL: "/fb/v2/static",
    TusSettings: { chunkSize: 1024, retryCount: 3 },
  });
});

const tus = vi.hoisted(() => ({
  supported: true,
  uploads: [] as {
    file: unknown;
    options: Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    start: () => void;
    abort: (terminate: boolean) => Promise<void>;
  }[],
}));

vi.mock("tus-js-client", () => {
  class DetailedError extends Error {
    constructor(
      message: string,
      public originalResponse: unknown
    ) {
      super(message);
    }
  }
  class Upload {
    start = vi.fn();
    abort = vi.fn(async () => {});
    constructor(
      public file: unknown,
      public options: Record<string, unknown>
    ) {
      tus.uploads.push(this);
    }
  }
  return {
    Upload,
    DetailedError,
    get isSupported() {
      return tus.supported;
    },
  };
});

const response = (status: number, body = "") => ({
  getStatus: () => status,
  getBody: () => body,
});

beforeEach(() => {
  tus.supported = true;
  tus.uploads = [];
  useAuthStore.setState({ jwt: "the-token" });
  FakeXHR.install();
});

afterEach(() => {
  useAuthStore.getState().clearUser();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the TUS upload", () => {
  it("creates the upload under BaseURL with the token and the overwrite flag", async () => {
    const file = new File(["data"], "a b.txt");
    const done = upload("/files/dir/a%20b.txt", file, true);
    await vi.waitFor(() => expect(tus.uploads).toHaveLength(1));

    const { options, start } = tus.uploads[0];
    expect(tus.uploads[0].file).toBe(file);
    expect(options.endpoint).toBe(
      `${window.location.origin}/fb/api/tus/dir/a%20b.txt?override=true`
    );
    expect(options.headers).toEqual({ "X-Auth": "the-token" });
    expect(options.chunkSize).toBe(1024);
    expect(options.retryDelays).toEqual([0, 1000, 2000]);
    expect(options.storeFingerprintForResuming).toBe(false);
    expect(start).toHaveBeenCalled();

    options.onSuccess();
    await expect(done).resolves.toBeUndefined();
  });

  it("does not retry a conflict", async () => {
    void upload("/files/a.txt", new File(["x"], "a.txt")).catch(() => {});
    await vi.waitFor(() => expect(tus.uploads).toHaveLength(1));
    const { onShouldRetry } = tus.uploads[0].options;

    expect(onShouldRetry({ originalResponse: response(409) })).toBe(false);
    expect(onShouldRetry({ originalResponse: response(500) })).toBe(true);
    expect(onShouldRetry({ originalResponse: null })).toBe(true);
  });

  it("rejects with the server's message", async () => {
    const { DetailedError } = await import("tus-js-client");
    vi.spyOn(console, "error").mockImplementation(() => {});
    const done = upload("/files/a.txt", new File(["x"], "a.txt"));
    await vi.waitFor(() => expect(tus.uploads).toHaveLength(1));

    tus.uploads[0].options.onError(
      new (DetailedError as unknown as new (m: string, r: unknown) => Error)(
        "failed",
        response(409, "409 Conflict")
      )
    );

    await expect(done).rejects.toThrow("409 Conflict");
  });

  it("stops and removes the upload when the signal aborts", async () => {
    const controller = new AbortController();
    const done = upload(
      "/files/a.txt",
      new File(["x"], "a.txt"),
      false,
      undefined,
      controller.signal
    );
    await vi.waitFor(() => expect(tus.uploads).toHaveLength(1));

    controller.abort();

    await expect(done).rejects.toThrow(UPLOAD_ABORTED);
    expect(tus.uploads[0].abort).toHaveBeenCalledWith(true);
  });

  it("turns off retries for a retry count below one", () => {
    expect(computeRetryDelays({ retryCount: 0, chunkSize: 1 })).toBeUndefined();
    expect(computeRetryDelays({ retryCount: 7, chunkSize: 1 })).toEqual([
      0, 1000, 2000, 4000, 8000, 16000, 20000,
    ]);
  });
});

describe("post", () => {
  it("uploads a file with TUS when the browser supports it", async () => {
    void api.post("/files/a.txt", new File(["x"], "a.txt"));

    await vi.waitFor(() => expect(tus.uploads).toHaveLength(1));
    expect(FakeXHR.requests).toHaveLength(0);
  });

  it("creates a folder through the resources API", async () => {
    const done = api.post("/files/new%20dir/");
    await vi.waitFor(() => expect(FakeXHR.requests).toHaveLength(1));

    const [xhr] = FakeXHR.requests;
    expect(xhr.method).toBe("POST");
    expect(xhr.url).toBe("/fb/api/resources/new%20dir/?override=false");
    expect(xhr.headers["X-Auth"]).toBe("the-token");
    xhr.respond(200);

    await expect(done).resolves.toBe("");
    expect(tus.uploads).toHaveLength(0);
  });

  it("falls back to the resources API without TUS and reports progress", async () => {
    tus.supported = false;
    const file = new File(["data"], "a.txt");
    const progress = vi.fn();
    const done = api.post("/files/a.txt", file, true, progress);
    await vi.waitFor(() => expect(FakeXHR.requests).toHaveLength(1));

    const [xhr] = FakeXHR.requests;
    expect(xhr.url).toBe("/fb/api/resources/a.txt?override=true");
    expect(xhr.body).toBe(file);
    xhr.progress(3);
    expect(progress).toHaveBeenCalledWith(
      expect.objectContaining({ loaded: 3 })
    );
    xhr.respond(200);

    await expect(done).resolves.toBe("");
  });

  it("rejects a conflict with the server's message", async () => {
    tus.supported = false;
    const done = api.post("/files/a.txt", new File(["data"], "a.txt"));
    await vi.waitFor(() => expect(FakeXHR.requests).toHaveLength(1));

    FakeXHR.requests[0].respond(409, "409 Conflict\n");

    await expect(done).rejects.toMatchObject({
      message: "409 Conflict",
      status: 409,
    });
  });

  it("aborts a resources API upload", async () => {
    tus.supported = false;
    const controller = new AbortController();
    const done = api.post(
      "/files/a.txt",
      new File(["data"], "a.txt"),
      false,
      undefined,
      controller.signal
    );
    await vi.waitFor(() => expect(FakeXHR.requests).toHaveLength(1));

    controller.abort();

    await expect(done).rejects.toThrow(UPLOAD_ABORTED);
    expect(FakeXHR.requests[0].aborted).toBe(true);
  });
});
