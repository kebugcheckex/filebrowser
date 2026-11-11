import i18next from "@/i18n";
import { showError, showSuccess } from "@/stores/notifications";
import { copy } from "@/utils/clipboard";

/**
 * Copies a link and says whether it worked, like copyToClipboard in the Vue
 * share views: a refused write is tried once more after asking for the
 * clipboard permission.
 */
export async function copyLink(text: string) {
  try {
    await copy({ text });
  } catch {
    try {
      await copy({ text }, { permission: true });
    } catch (error) {
      showError(error);
      return;
    }
  }
  showSuccess(i18next.t("success.linkCopied"));
}
