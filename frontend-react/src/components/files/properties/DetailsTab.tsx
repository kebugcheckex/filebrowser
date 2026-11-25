import { lazy, Suspense, type ReactNode } from "react";
import Box from "@mui/material/Box";
import CircularProgress from "@mui/material/CircularProgress";
import Typography from "@mui/material/Typography";
import { useTranslation } from "react-i18next";
import dayjs from "@/utils/dayjs";
import CopyButton from "@/components/files/properties/CopyButton";
import PropertyList, {
  type Property,
} from "@/components/files/properties/PropertyList";
import useNumbers from "@/components/files/properties/useNumbers";
import mediaSections from "@/components/files/properties/mediaSections";
import { useAuthStore } from "@/stores/auth";

// pdf.js is large, so it is loaded with the PDF viewer's chunk, and only
// when the tab of a PDF is opened.
const PdfDetails = lazy(
  () => import("@/components/files/properties/PdfDetails")
);

/** A group of details under a heading, such as "Image" or "Camera". */
export function DetailsSection({
  title,
  rows,
}: {
  title: string;
  rows: Property[];
}) {
  if (rows.length === 0) return null;
  return (
    <Box component="section" sx={{ "& + &": { mt: 3 } }}>
      <Typography
        variant="subtitle2"
        component="h3"
        sx={{ mb: 1, color: "text.secondary" }}
      >
        {title}
      </Typography>
      <PropertyList properties={rows} />
    </Box>
  );
}

export function DetailsMessage({ children }: { children: ReactNode }) {
  return (
    <Typography variant="body2" sx={{ color: "text.secondary" }}>
      {children}
    </Typography>
  );
}

export function DetailsLoading() {
  const { t } = useTranslation();
  return (
    <Box sx={{ display: "flex", justifyContent: "center", py: 3 }}>
      <CircularProgress size={32} aria-label={t("properties.loadingDetails")} />
    </Box>
  );
}

/** Leaves out the rows whose value is missing. */
function rows(...list: (Property | false | undefined)[]): Property[] {
  return list.filter(
    (row): row is Property => row !== false && row !== undefined
  );
}

/**
 * The Details tab: what the content of a file says about it. The server
 * reads images, audio and video, text and zip archives (`details`:
 * undefined while it loads, null if it failed); a PDF is read here, with
 * pdf.js.
 */
export default function DetailsTab({
  details,
  pdfURL,
}: {
  details: ResourceDetails | null | undefined;
  /** Read in the browser instead, for a PDF. */
  pdfURL?: string;
}) {
  const { t, i18n } = useTranslation();
  const { number, sizeText } = useNumbers();
  const admin = useAuthStore((state) => state.user?.perm.admin === true);

  if (pdfURL !== undefined) {
    return (
      <Suspense fallback={<DetailsLoading />}>
        <PdfDetails url={pdfURL} />
      </Suspense>
    );
  }
  if (details === undefined) return <DetailsLoading />;
  if (details === null) {
    return <DetailsMessage>{t("properties.detailsFailed")}</DetailsMessage>;
  }

  const yesNo = (value: boolean) =>
    t(value ? "properties.yes" : "properties.no");
  const sections: { title: string; rows: Property[] }[] = [];

  const { image, media, text, archive } = details;
  // Only an admin can install ffprobe, so only an admin is told about it.
  const mediaUnavailable =
    admin && (details.unavailable?.includes("media") ?? false);
  if (image !== undefined) {
    const exif = image.exif;
    sections.push({
      title: t("properties.image"),
      rows: rows(
        image.width !== undefined &&
          image.height !== undefined && {
            label: t("properties.dimensions"),
            value: t("properties.pixels", {
              width: number(image.width),
              height: number(image.height),
            }),
          },
        image.format !== undefined && {
          label: t("properties.format"),
          value: image.format.toUpperCase(),
        },
        image.colorModel !== undefined && {
          label: t("properties.colorModel"),
          value: image.colorModel,
        },
        exif?.orientation !== undefined &&
          exif.orientation >= 1 &&
          exif.orientation <= 8 && {
            label: t("properties.orientation"),
            value: t(`properties.orientations.${exif.orientation}`),
          }
      ),
    });
    if (exif !== undefined) {
      // The model often repeats the make: "Canon" and "Canon EOS R5".
      const camera = [exif.make, exif.model]
        .filter((part): part is string => !!part)
        .reduce(
          (name, part) =>
            part.toLowerCase().startsWith(name.toLowerCase())
              ? part
              : `${name} ${part}`,
          ""
        )
        .trim();
      sections.push({
        title: t("properties.camera"),
        rows: rows(
          camera !== "" && {
            label: t("properties.cameraModel"),
            value: camera,
          },
          exif.lens !== undefined && {
            label: t("properties.lens"),
            value: exif.lens,
          },
          exif.taken !== undefined &&
            dayjs(exif.taken).isValid() && {
              label: t("properties.taken"),
              // The camera's clock, which has no time zone.
              value: dayjs(exif.taken).format("LLL"),
            },
          exif.exposure !== undefined && {
            label: t("properties.exposure"),
            value: t("properties.seconds", { value: exif.exposure }),
          },
          exif.fNumber !== undefined && {
            label: t("properties.aperture"),
            value: `f/${number(exif.fNumber)}`,
          },
          exif.iso !== undefined && {
            label: t("properties.iso"),
            value: number(exif.iso),
          },
          exif.focalLength !== undefined && {
            label: t("properties.focalLength"),
            value: t("properties.millimeters", {
              value: number(exif.focalLength),
            }),
          }
        ),
      });
      const gps = exif.gps;
      if (gps !== undefined) {
        const coordinates = `${gps.lat.toFixed(6)}, ${gps.lon.toFixed(6)}`;
        sections.push({
          title: t("properties.gps"),
          rows: rows(
            {
              label: t("properties.coordinates"),
              value: coordinates,
              copy: (
                <CopyButton
                  text={coordinates}
                  label={t("properties.copyCoordinates")}
                />
              ),
            },
            gps.alt !== undefined && {
              label: t("properties.altitude"),
              value: t("properties.meters", {
                value: number(gps.alt, { maximumFractionDigits: 1 }),
              }),
            }
          ),
        });
      }
    }
  }

  if (media !== undefined) {
    sections.push(...mediaSections(media, t, number, i18n.language));
  }

  if (text !== undefined) {
    const lines = number(text.lines);
    sections.push({
      title: t("properties.text"),
      rows: rows(
        {
          label: t("properties.lines"),
          value: text.truncated
            ? t("properties.atLeast", { value: lines })
            : lines,
        },
        text.lineEnding !== undefined && {
          label: t("properties.lineEndings"),
          value: t(`properties.lineEnding.${text.lineEnding}`),
        },
        {
          label: t("properties.encoding"),
          value:
            text.encoding === undefined
              ? t("properties.unknownEncoding")
              : t(`properties.encodings.${text.encoding}`),
        },
        { label: t("properties.bom"), value: yesNo(text.bom) }
      ),
    });
  }

  if (archive !== undefined) {
    sections.push({
      title: t("properties.archive"),
      rows: [
        { label: t("properties.format"), value: archive.format.toUpperCase() },
        { label: t("properties.entries"), value: number(archive.entries) },
        {
          label: t("properties.uncompressedSize"),
          value: sizeText(archive.uncompressedSize),
        },
        { label: t("properties.encrypted"), value: yesNo(archive.encrypted) },
      ],
    });
  }

  if (mediaUnavailable) {
    return <DetailsMessage>{t("properties.mediaUnavailable")}</DetailsMessage>;
  }
  const shown = sections.filter((section) => section.rows.length > 0);
  if (shown.length === 0) {
    return <DetailsMessage>{t("properties.noDetails")}</DetailsMessage>;
  }
  return (
    <>
      {shown.map((section) => (
        <DetailsSection key={section.title} {...section} />
      ))}
      {text?.truncated && (
        <Box sx={{ mt: 2 }}>
          <DetailsMessage>{t("properties.textTruncated")}</DetailsMessage>
        </Box>
      )}
    </>
  );
}
