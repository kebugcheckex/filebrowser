import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import dayjs from "@/utils/dayjs";
import {
  DetailsLoading,
  DetailsMessage,
  DetailsSection,
} from "@/components/files/properties/DetailsTab";
import type { Property } from "@/components/files/properties/PropertyList";
import useNumbers from "@/components/files/properties/useNumbers";
import { documentParameters, pdfjsLib, startWorker } from "@/viewers/pdf/pdfjs";

interface PdfInfo {
  pages: number;
  version?: string;
  title?: string;
  author?: string;
  subject?: string;
  creator?: string;
  producer?: string;
  created?: Date;
  modified?: Date;
  encrypted: boolean;
}

type State =
  | { status: "loading" }
  | { status: "done"; info: PdfInfo }
  | { status: "password" }
  | { status: "failed" };

const text = (value: unknown) =>
  typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;

const date = (value: unknown) =>
  typeof value === "string"
    ? (pdfjsLib.PDFDateString.toDateObject(value) ?? undefined)
    : undefined;

/**
 * The details of a PDF, read in the browser with pdf.js so the server needs
 * no PDF parser. pdf.js reads only the parts it needs, with Range requests
 * to /api/raw, which checks the download permission. A document behind a
 * password is not opened: the dialog never asks for one.
 */
export default function PdfDetails({ url }: { url: string }) {
  const { t } = useTranslation();
  const { number } = useNumbers();
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    let live = true;
    setState({ status: "loading" });
    startWorker();
    const task = pdfjsLib.getDocument({
      ...documentParameters(url),
      disableAutoFetch: true,
      disableStream: true,
    });
    task.onPassword = () => {
      if (live) setState({ status: "password" });
      void task.destroy();
    };
    task.promise
      .then(async (document) => {
        const { info } = await document.getMetadata();
        const fields = info as Record<string, unknown>;
        return {
          pages: document.numPages,
          version: text(fields.PDFFormatVersion),
          title: text(fields.Title),
          author: text(fields.Author),
          subject: text(fields.Subject),
          creator: text(fields.Creator),
          producer: text(fields.Producer),
          created: date(fields.CreationDate),
          modified: date(fields.ModDate),
          encrypted: text(fields.EncryptFilterName) !== undefined,
        };
      })
      .then(
        (info) => {
          if (live) setState({ status: "done", info });
        },
        () => {
          if (live) {
            setState((value) =>
              value.status === "password" ? value : { status: "failed" }
            );
          }
        }
      );
    return () => {
      live = false;
      void task.destroy();
    };
  }, [url]);

  switch (state.status) {
    case "loading":
      return <DetailsLoading />;
    case "password":
      return <DetailsMessage>{t("properties.pdfPassword")}</DetailsMessage>;
    case "failed":
      return <DetailsMessage>{t("properties.detailsFailed")}</DetailsMessage>;
  }

  const { info } = state;
  const time = (value: Date) => (
    <time dateTime={value.toISOString()}>{dayjs(value).format("LLL")}</time>
  );
  const rows: Property[] = [
    { label: t("properties.pages"), value: number(info.pages) },
  ];
  const optional: [string, React.ReactNode | undefined][] = [
    [t("properties.pdfTitle"), info.title],
    [t("properties.author"), info.author],
    [t("properties.subject"), info.subject],
    [t("properties.pdfCreator"), info.creator],
    [t("properties.pdfProducer"), info.producer],
    [t("properties.created"), info.created && time(info.created)],
    [t("properties.modified"), info.modified && time(info.modified)],
    [t("properties.pdfVersion"), info.version],
  ];
  for (const [label, value] of optional) {
    if (value !== undefined) rows.push({ label, value });
  }
  rows.push({
    label: t("properties.encrypted"),
    value: t(info.encrypted ? "properties.yes" : "properties.no"),
  });
  return <DetailsSection title={t("properties.document")} rows={rows} />;
}
