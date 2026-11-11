// Copied from frontend/src/api/tus.ts, with two changes:
// - tus-js-client is imported on the first upload, so it stays out of the
//   entry chunk.
// - An AbortSignal cancels an upload, instead of the module-wide list that
//   abortAllUploads walks in the Vue UI.
// Keep the retry and 409 rules in step with the Vue copy.
import type { DetailedError } from "tus-js-client";
import { useAuthStore } from "@/stores/auth";
import { baseURL, tusEndpoint, tusSettings, origin } from "@/utils/constants";
import { removePrefix } from "./utils";

const RETRY_BASE_DELAY = 1000;
const RETRY_MAX_DELAY = 20000;

/** The message an upload canceled with its signal rejects with. */
export const UPLOAD_ABORTED = "Upload aborted";

let tusModule: Promise<typeof import("tus-js-client")> | undefined;

/** Imports tus-js-client once, and again after a failed attempt. */
const loadTus = () =>
  (tusModule ??= import("tus-js-client").catch((error: unknown) => {
    tusModule = undefined;
    throw error;
  }));

export async function upload(
  filePath: string,
  content: ApiContent = "",
  overwrite = false,
  onupload?: (event: { loaded: number }) => void,
  signal?: AbortSignal
) {
  if (!tusSettings) {
    // Shouldn't happen as we check for tus support before calling this function
    throw new Error("Tus.io settings are not defined");
  }

  filePath = removePrefix(filePath);
  const resourcePath = `${tusEndpoint}${filePath}?override=${overwrite}`;

  // Exit early because of typescript, tus content can't be a string
  if (content === "") {
    return false;
  }
  if (signal?.aborted) {
    throw new Error(UPLOAD_ABORTED);
  }

  const tus = await loadTus();
  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      // true also asks the server to drop the partial upload.
      void upload.abort(true).catch(() => {});
      reject(new Error(UPLOAD_ABORTED));
    };
    const settle = () => signal?.removeEventListener("abort", onAbort);

    const upload = new tus.Upload(content, {
      endpoint: `${origin}${baseURL}${resourcePath}`,
      chunkSize: tusSettings.chunkSize,
      retryDelays: computeRetryDelays(tusSettings),
      parallelUploads: 1,
      storeFingerprintForResuming: false,
      headers: {
        "X-Auth": useAuthStore.getState().jwt,
      },
      onShouldRetry: function (err) {
        const status = err.originalResponse
          ? err.originalResponse.getStatus()
          : 0;

        // Do not retry for file conflict.
        if (status === 409) {
          return false;
        }

        return true;
      },
      onError: function (error: Error | DetailedError) {
        settle();

        const message =
          error instanceof tus.DetailedError
            ? error.originalResponse === null
              ? "000 No connection"
              : error.originalResponse.getBody() ||
                `${error.originalResponse.getStatus()}`
            : "Upload failed";

        console.error(error);

        reject(new Error(message));
      },
      onProgress: function (bytesUploaded) {
        onupload?.({ loaded: bytesUploaded });
      },
      onSuccess: function () {
        settle();
        resolve();
      },
    });
    signal?.addEventListener("abort", onAbort, { once: true });
    upload.start();
  });
}

export function computeRetryDelays(
  tusSettings: TusSettings
): number[] | undefined {
  if (!tusSettings.retryCount || tusSettings.retryCount < 1) {
    // Disable retries altogether
    return undefined;
  }
  // The tus client expects our retries as an array with computed backoffs
  // E.g.: [0, 3000, 5000, 10000, 20000]
  const retryDelays = [];
  let delay = 0;

  for (let i = 0; i < tusSettings.retryCount; i++) {
    retryDelays.push(Math.min(delay, RETRY_MAX_DELAY));
    delay =
      delay === 0 ? RETRY_BASE_DELAY : Math.min(delay * 2, RETRY_MAX_DELAY);
  }

  return retryDelays;
}

// useTus in the Vue copy. The use prefix would read as a React hook.
export async function canUseTus(content: ApiContent) {
  return content instanceof Blob && (await loadTus()).isSupported === true;
}
