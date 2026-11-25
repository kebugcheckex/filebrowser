import { useTranslation } from "react-i18next";
import { filesize } from "@/utils";

/** Numbers and sizes as the properties dialog shows them. */
export default function useNumbers() {
  const { t, i18n } = useTranslation();
  const number = (value: number, options?: Intl.NumberFormatOptions) =>
    new Intl.NumberFormat(i18n.language, options).format(value);
  const bytes = (size: number) =>
    t("properties.bytes", { count: size, n: number(size) });
  /** "1.2 MB (1,234,567 bytes)", or only the bytes below a KiB. */
  const sizeText = (size: number) =>
    size < 1024 ? bytes(size) : `${filesize(size)} (${bytes(size)})`;
  return { number, sizeText };
}
