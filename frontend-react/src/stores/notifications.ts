import { create } from "zustand";
import { StatusError } from "@/api/utils";

export interface Notification {
  id: number;
  message: string;
  severity: "success" | "error";
}

interface NotificationState {
  current: Notification | null;
  showSuccess: (message: string) => void;
  showError: (error: unknown) => void;
  dismiss: () => void;
}

let nextId = 1;

// The React counterpart of $showError and $showSuccess in the Vue UI. One
// message is shown at a time and a new one replaces it.
export const useNotificationStore = create<NotificationState>()((set) => ({
  current: null,
  showSuccess: (message) =>
    set({ current: { id: nextId++, message, severity: "success" } }),
  showError: (error) => {
    // A request canceled on purpose (navigation) is not an error.
    if (error instanceof StatusError && error.is_canceled) return;
    const message = error instanceof Error ? error.message : String(error);
    set({ current: { id: nextId++, message, severity: "error" } });
  },
  dismiss: () => set({ current: null }),
}));

export const showError = (error: unknown) =>
  useNotificationStore.getState().showError(error);
export const showSuccess = (message: string) =>
  useNotificationStore.getState().showSuccess(message);
