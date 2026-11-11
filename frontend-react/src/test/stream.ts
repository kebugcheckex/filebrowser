/**
 * A response body the test writes to piece by piece, like the NDJSON stream
 * of http/search.go. Aborting `signal` errors the body as a browser does.
 */
export function controlledStream(signal?: AbortSignal | null) {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c;
    },
  });
  signal?.addEventListener("abort", () =>
    controller.error(
      new DOMException("The user aborted a request.", "AbortError")
    )
  );
  return {
    body,
    write: (text: string) => controller.enqueue(encoder.encode(text)),
    end: () => controller.close(),
    fail: (error: unknown) => controller.error(error),
  };
}
