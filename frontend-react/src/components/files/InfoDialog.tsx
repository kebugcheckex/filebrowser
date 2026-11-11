import { useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import Link from "@mui/material/Link";
import Typography from "@mui/material/Typography";
import { useTranslation } from "react-i18next";
import { fullTime, humanSize, humanTime } from "@/components/files/format";
import { showError } from "@/stores/notifications";

const algorithms: { algo: ChecksumAlg; label: string }[] = [
  { algo: "md5", label: "MD5" },
  { algo: "sha1", label: "SHA1" },
  { algo: "sha256", label: "SHA256" },
  { algo: "sha512", label: "SHA512" },
];

/**
 * The information about one file, like Info.vue: its name, size, image
 * resolution and date, and its checksums, each computed by the server only
 * when asked for, because that reads the whole file.
 */
export default function InfoDialog({
  item,
  dateFormat = false,
  checksum,
  onClose,
}: {
  item: ResourceBase;
  dateFormat?: boolean;
  checksum: (algo: ChecksumAlg) => Promise<string>;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [sums, setSums] = useState<Partial<Record<ChecksumAlg, string>>>({});
  const [pending, setPending] = useState<ChecksumAlg[]>([]);

  const show = (algo: ChecksumAlg) => {
    setPending((value) => [...value, algo]);
    checksum(algo)
      .then((sum) => setSums((value) => ({ ...value, [algo]: sum })), showError)
      .finally(() =>
        setPending((value) => value.filter((other) => other !== algo))
      );
  };

  const field = (label: string, value: React.ReactNode) => (
    <Typography sx={{ overflowWrap: "anywhere" }}>
      <strong>{label}:</strong> {value}
    </Typography>
  );

  return (
    <Dialog open fullWidth maxWidth="sm" onClose={onClose}>
      <DialogTitle>{t("prompts.fileInfo")}</DialogTitle>
      <DialogContent sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
        <Typography sx={{ overflowWrap: "anywhere" }}>
          <strong>{t("prompts.displayName")}</strong> {item.name}
        </Typography>
        {field(t("prompts.size"), humanSize(item))}
        {item.resolution !== undefined &&
          field(
            t("prompts.resolution"),
            `${item.resolution.width} x ${item.resolution.height}`
          )}
        {field(
          t("prompts.lastModified"),
          <time dateTime={item.modified} title={fullTime(item.modified)}>
            {humanTime(item.modified, dateFormat)}
          </time>
        )}
        {algorithms.map(({ algo, label }) => (
          <Box key={algo}>
            {field(
              label,
              sums[algo] !== undefined ? (
                <Box
                  component="code"
                  sx={{ fontSize: "0.875em", userSelect: "all" }}
                >
                  {sums[algo]}
                </Box>
              ) : (
                <Link
                  component="button"
                  type="button"
                  disabled={pending.includes(algo)}
                  aria-label={`${t("prompts.show")} ${label}`}
                  onClick={() => show(algo)}
                  sx={{ verticalAlign: "baseline" }}
                >
                  {t("prompts.show")}
                </Link>
              )
            )}
          </Box>
        ))}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t("buttons.ok")}</Button>
      </DialogActions>
    </Dialog>
  );
}
