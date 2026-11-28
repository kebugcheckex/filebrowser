import { create } from "zustand";

/**
 * How long a copy or move runs before its progress shows. A rename on one
 * volume finishes well before this, so it never flashes the panel; a copy of
 * large files to another volume can take minutes.
 */
export const TRANSFER_DELAY = 400;

export interface Transfer {
  id: number;
  action: "copy" | "move";
  /** The name of the item, when there is only one. */
  name?: string;
  total: number;
  done: number;
}

interface TransferState {
  /** The transfers that have run longer than TRANSFER_DELAY. */
  transfers: Transfer[];
}

export const useTransferStore = create<TransferState>()(() => ({
  transfers: [],
}));

let nextId = 1;

const update = (id: number, change: (transfer: Transfer) => Transfer[]) => {
  useTransferStore.setState((state) => ({
    transfers: state.transfers.flatMap((transfer) =>
      transfer.id === id ? change(transfer) : [transfer]
    ),
  }));
};

/**
 * Sends one request per item, all at once, and shows how many have finished
 * once they take longer than TRANSFER_DELAY. It resolves when every request
 * has finished, and rejects then with the first error, so the caller sees
 * the final state of the folders.
 */
export async function trackTransfer<T extends { name: string }>(
  action: "copy" | "move",
  items: T[],
  send: (item: T) => Promise<unknown>
): Promise<void> {
  const id = nextId++;
  let done = 0;
  let shown = false;

  const timer = window.setTimeout(() => {
    shown = true;
    useTransferStore.setState((state) => ({
      transfers: [
        ...state.transfers,
        {
          id,
          action,
          name: items.length === 1 ? items[0].name : undefined,
          total: items.length,
          done,
        },
      ],
    }));
  }, TRANSFER_DELAY);

  try {
    const results = await Promise.allSettled(
      items.map((item) =>
        send(item).finally(() => {
          done++;
          if (shown) update(id, (transfer) => [{ ...transfer, done }]);
        })
      )
    );
    const failed = results.find((result) => result.status === "rejected");
    if (failed !== undefined) throw failed.reason;
  } finally {
    window.clearTimeout(timer);
    if (shown) update(id, () => []);
  }
}
