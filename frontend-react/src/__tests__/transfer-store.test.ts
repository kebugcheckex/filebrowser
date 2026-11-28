import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  TRANSFER_DELAY,
  trackTransfer,
  useTransferStore,
} from "@/stores/transfer";

interface Held {
  resolve: () => void;
  reject: (error: Error) => void;
}

let held: Held[];

const send = () =>
  new Promise<void>((resolve, reject) => held.push({ resolve, reject }));

const items = (...names: string[]) => names.map((name) => ({ name }));

const transfers = () => useTransferStore.getState().transfers;

beforeEach(() => {
  vi.useFakeTimers();
  held = [];
});

afterEach(() => {
  vi.useRealTimers();
  useTransferStore.setState({ transfers: [] });
});

describe("trackTransfer", () => {
  it("never shows a transfer that finishes quickly", async () => {
    const done = trackTransfer("move", items("a"), send);
    held[0].resolve();
    await done;
    await vi.advanceTimersByTimeAsync(TRANSFER_DELAY);
    expect(transfers()).toEqual([]);
  });

  it("shows a slow transfer, counts the finished items and removes it", async () => {
    const done = trackTransfer("copy", items("a", "b"), send);
    expect(held).toHaveLength(2);
    held[0].resolve();
    await vi.advanceTimersByTimeAsync(TRANSFER_DELAY);
    expect(transfers()).toEqual([
      expect.objectContaining({ action: "copy", total: 2, done: 1 }),
    ]);
    expect(transfers()[0].name).toBeUndefined();

    held[1].resolve();
    await done;
    expect(transfers()).toEqual([]);
  });

  it("names a single item", async () => {
    const done = trackTransfer("move", items("big.iso"), send);
    await vi.advanceTimersByTimeAsync(TRANSFER_DELAY);
    expect(transfers()[0].name).toBe("big.iso");
    held[0].resolve();
    await done;
  });

  it("rejects with the first error once every item has finished", async () => {
    const done = trackTransfer("move", items("a", "b", "c"), send);
    let settled = false;
    done.catch(() => undefined).finally(() => (settled = true));
    await vi.advanceTimersByTimeAsync(TRANSFER_DELAY);

    held[1].reject(new Error("first"));
    held[2].reject(new Error("second"));
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(false);
    expect(transfers()[0].done).toBe(2);

    held[0].resolve();
    await expect(done).rejects.toThrow("first");
    expect(transfers()).toEqual([]);
  });
});
