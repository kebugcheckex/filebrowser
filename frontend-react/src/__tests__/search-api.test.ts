import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { search } from "@/api";
import type { SearchResult } from "@/api/search";
import { StatusError } from "@/api/utils";
import { useAuthStore } from "@/stores/auth";
import { controlledStream } from "@/test/stream";

// A server started with --baseURL /fb.
vi.hoisted(() => {
  Object.assign(window.FileBrowser, { BaseURL: "/fb", UIBaseURL: "/fb/v2" });
});

let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;
let stream: ReturnType<typeof controlledStream>;

beforeEach(() => {
  useAuthStore.setState({ jwt: "the-token" });
  fetchMock = vi.fn<typeof fetch>(async (_input, init) => {
    stream = controlledStream(init?.signal);
    return new Response(stream.body, { status: 200 });
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  useAuthStore.getState().clearUser();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Waits until the request went out and the stream exists. */
const started = () =>
  vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

describe("search", () => {
  it("streams the results with their URLs below the folder searched", async () => {
    const results: SearchResult[] = [];
    const done = search(
      "/files/a%23b/",
      'type:image "x y"',
      new AbortController().signal,
      (item) => results.push(item)
    );
    await started();

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/fb/api/search/a%23b/?query=type%3Aimage%20%22x%20y%22");
    expect((init?.headers as Record<string, string>)["X-Auth"]).toBe(
      "the-token"
    );

    // A line split across chunks, the empty heartbeat line, and a last line
    // without its newline.
    stream.write('{"dir":false,"path":"c d/x#1.png"}\n{"dir":tr');
    stream.write('ue,"path":"sub"}\n\n');
    stream.write('{"dir":false,"path":"100%.png"}');
    stream.end();
    await done;

    expect(results).toEqual([
      {
        dir: false,
        path: "c d/x#1.png",
        url: "/files/a%23b/c%20d/x%231.png",
      },
      { dir: true, path: "sub", url: "/files/a%23b/sub/" },
      { dir: false, path: "100%.png", url: "/files/a%23b/100%25.png" },
    ]);
  });

  it("searches a folder URL given without its trailing slash", async () => {
    const done = search(
      "/files/docs",
      "x",
      new AbortController().signal,
      () => {}
    );
    await started();
    stream.end();
    await done;

    expect(fetchMock.mock.calls[0][0]).toBe("/fb/api/search/docs/?query=x");
  });

  it("rejects as canceled when aborted, after the results so far", async () => {
    const controller = new AbortController();
    const results: SearchResult[] = [];
    const done = search("/files/", "x", controller.signal, (item) =>
      results.push(item)
    );
    await started();
    stream.write('{"dir":false,"path":"one"}\n');
    await vi.waitFor(() => expect(results).toHaveLength(1));

    controller.abort();

    const error = await done.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(StatusError);
    expect((error as StatusError).is_canceled).toBe(true);
    expect(results.map((item) => item.path)).toEqual(["one"]);
  });

  it("reports a connection that drops while reading", async () => {
    const done = search("/files/", "x", new AbortController().signal, () => {});
    await started();
    stream.fail(new TypeError("network error"));

    const error = await done.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(StatusError);
    expect((error as StatusError).status).toBe(0);
    expect((error as StatusError).is_canceled).toBeFalsy();
  });

  it("rejects with the status of a failed request", async () => {
    fetchMock.mockResolvedValueOnce(new Response("", { status: 500 }));

    const error = await search(
      "/files/",
      "x",
      new AbortController().signal,
      () => {}
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(StatusError);
    expect((error as StatusError).status).toBe(500);
  });
});
