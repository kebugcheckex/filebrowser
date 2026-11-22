import { useEffect, useState } from "react";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import CheckIcon from "@mui/icons-material/Check";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import { useTranslation } from "react-i18next";
import { showError } from "@/stores/notifications";
import { copyText } from "@/utils/copyLink";

/** How long the button says "Copied" after a copy. */
const CONFIRM_MS = 1500;

/**
 * A small button that copies `text`, and confirms in its tooltip and icon
 * rather than with a notification.
 */
export default function CopyButton({
  text,
  label,
}: {
  text: string;
  label: string;
}) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), CONFIRM_MS);
    return () => clearTimeout(timer);
  }, [copied]);

  const copy = () => {
    copyText(text).then(() => setCopied(true), showError);
  };

  return (
    <Tooltip title={copied ? t("properties.copied") : label}>
      <IconButton size="small" aria-label={label} onClick={copy}>
        {copied ? (
          <CheckIcon fontSize="inherit" color="success" />
        ) : (
          <ContentCopyIcon fontSize="inherit" />
        )}
      </IconButton>
    </Tooltip>
  );
}
