import { useTranslation } from "react-i18next";
import NameDialog from "@/components/files/NameDialog";

/**
 * Asks for the new name of `item`, like Rename.vue. `siblings` holds the
 * names next to it, or null while they load. A name taken by a sibling is
 * refused; one that differs only in case is a rename of the item itself.
 */
export default function RenameDialog({
  item,
  siblings,
  onConfirm,
  onCancel,
}: {
  item: { name: string; isDir: boolean };
  siblings: string[] | null;
  onConfirm: (name: string) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const dot = item.name.lastIndexOf(".");
  // The name without its extension, unless it is a folder or a dotfile.
  const selectTo = item.isDir || dot <= 0 ? item.name.length : dot;

  return (
    <NameDialog
      title={t("prompts.rename")}
      message={
        <>
          {t("prompts.renameMessage")} <code>{item.name}</code>:
        </>
      }
      label={t("prompts.rename")}
      submitLabel={t("buttons.rename")}
      cancelLabel={t("buttons.cancel")}
      initial={item.name}
      selectTo={selectTo}
      error={(name) =>
        name !== item.name && siblings?.includes(name)
          ? t("prompts.renameConflict")
          : undefined
      }
      canSubmit={(name) =>
        name !== "" && name !== item.name && siblings !== null
      }
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
