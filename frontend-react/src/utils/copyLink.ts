import i18next from "@/i18n";
import { showError, showSuccess } from "@/stores/notifications";
import { copy } from "@/utils/clipboard";

/**
 * Copies text to the clipboard. A refused write is tried once more after
 * asking for the clipboard permission, like copyToClipboard in the Vue share
 * views. Rejects when both attempts fail.
 */
export async function copyText(text: string) {
  try {
    await copy({ text });
  } catch {
    await copy({ text }, { permission: true });
  }
}

/** Copies a link and says whether it worked. */
export async function copyLink(text: string) {
  try {
    await copyText(text);
  } catch (error) {
    showError(error);
    return;
  }
  showSuccess(i18next.t("success.linkCopied"));
}
