import { StatusError } from "./utils";

/**
 * Reads a response of newline-delimited JSON, as http/search.go and
 * http/dirsize.go write it, and calls `emit` with each non-empty line as it
 * arrives. A last line without a newline is not dropped. Aborting `signal`
 * rejects with a canceled StatusError, and a body that breaks off rejects
 * like a failed fetch.
 */
export async function readLines(
  res: Response,
  signal: AbortSignal | undefined,
  emit: (line: string) => void
) {
  if (!res.body) {
    throw new StatusError("000 No connection", 0);
  }
  const each = (line: string) => {
    if (line) emit(line);
  };

  try {
    // Streaming, where the browser supports it, shows lines as they come.
    if (typeof res.body.pipeThrough === "function") {
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (value) buffer += value;
        const lines = buffer.split("\n");
        // Keep the incomplete last line for the next chunk.
        buffer = lines.pop() ?? "";
        lines.forEach(each);
        if (done) break;
      }
      each(buffer);
    } else {
      (await res.text()).split("\n").forEach(each);
    }
  } catch (e) {
    if (signal?.aborted) {
      throw new StatusError("000 No connection", 0, true);
    }
    // A connection that drops while reading fails with a TypeError.
    if (e instanceof TypeError) {
      throw new StatusError("000 No connection", 0);
    }
    throw e;
  }
}
