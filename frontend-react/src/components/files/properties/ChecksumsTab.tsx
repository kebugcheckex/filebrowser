import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import { useTranslation } from "react-i18next";
import CopyButton from "@/components/files/properties/CopyButton";
import PropertyList, {
  type Property,
} from "@/components/files/properties/PropertyList";

const algorithms: { algo: ChecksumAlg; label: string }[] = [
  { algo: "md5", label: "MD5" },
  { algo: "sha1", label: "SHA-1" },
  { algo: "sha256", label: "SHA-256" },
  { algo: "sha512", label: "SHA-512" },
];

/**
 * The checksums of a file. The server computes each one only when asked,
 * because that reads the whole file. The dialog keeps the results, so they
 * survive switching tabs.
 */
export default function ChecksumsTab({
  sums,
  pending,
  onCalculate,
}: {
  sums: Partial<Record<ChecksumAlg, string>>;
  pending: ChecksumAlg[];
  onCalculate: (algo: ChecksumAlg) => void;
}) {
  const { t } = useTranslation();

  const properties: Property[] = algorithms.map(({ algo, label }) => {
    const sum = sums[algo];
    return {
      label,
      value:
        sum === undefined ? (
          <Button
            size="small"
            disabled={pending.includes(algo)}
            aria-label={`${t("properties.calculate")} ${label}`}
            onClick={() => onCalculate(algo)}
            sx={{ ml: -1 }}
          >
            {t("properties.calculate")}
          </Button>
        ) : (
          <Box component="code" sx={{ fontSize: "0.875em", userSelect: "all" }}>
            {sum}
          </Box>
        ),
      copy:
        sum === undefined ? undefined : (
          <CopyButton
            text={sum}
            label={t("properties.copyChecksum", { algorithm: label })}
          />
        ),
    };
  });

  return <PropertyList properties={properties} />;
}
