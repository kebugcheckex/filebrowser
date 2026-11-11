import { useTranslation } from "react-i18next";
import NameDialog from "@/components/files/NameDialog";

/** Asks for the name of a new folder, like NewDir.vue. */
export default function NewFolderDialog({
  onConfirm,
  onCancel,
}: {
  onConfirm: (name: string) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  return (
    <NameDialog
      title={t("prompts.newDir")}
      message={t("prompts.newDirMessage")}
      label={t("prompts.newDir")}
      submitLabel={t("buttons.create")}
      cancelLabel={t("buttons.cancel")}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
