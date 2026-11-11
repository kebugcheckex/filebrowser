import { vi } from "vitest";

/**
 * A stand-in for XMLHttpRequest, which the resources API upload uses for its
 * progress events. install() puts it in place of the jsdom one, which would
 * go to the network, and each request waits for respond().
 */
export class FakeXHR {
  static requests: FakeXHR[] = [];
  /** Answers each request with this status as soon as it is sent. */
  static autoRespond: number | null = null;

  static install(autoRespond: number | null = null) {
    FakeXHR.requests = [];
    FakeXHR.autoRespond = autoRespond;
    vi.stubGlobal("XMLHttpRequest", FakeXHR);
  }

  method = "";
  url = "";
  headers: Record<string, string> = {};
  body: unknown = undefined;
  status = 0;
  responseText = "";
  aborted = false;
  upload: { onprogress: ((event: ProgressEvent) => void) | null } = {
    onprogress: null,
  };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;

  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }

  setRequestHeader(name: string, value: string) {
    this.headers[name] = value;
  }

  send(body: unknown) {
    this.body = body;
    FakeXHR.requests.push(this);
    const status = FakeXHR.autoRespond;
    if (status !== null) queueMicrotask(() => this.respond(status));
  }

  abort() {
    this.aborted = true;
    this.onabort?.();
  }

  progress(loaded: number) {
    this.upload.onprogress?.({ loaded } as ProgressEvent);
  }

  respond(status: number, responseText = "") {
    this.status = status;
    this.responseText = responseText;
    this.onload?.();
  }
}
