import { useEffect, useId, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import Divider from "@mui/material/Divider";
import LinearProgress from "@mui/material/LinearProgress";
import Link from "@mui/material/Link";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import Typography from "@mui/material/Typography";
import useMediaQuery from "@mui/material/useMediaQuery";
import { useTheme } from "@mui/material/styles";
import FileCopyIcon from "@mui/icons-material/FileCopy";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { files as api } from "@/api";
import FileIcon from "@/components/files/FileIcon";
import Thumbnail from "@/components/files/Thumbnail";
import { fullTime, humanTime } from "@/components/files/format";
import ChecksumsTab from "@/components/files/properties/ChecksumsTab";
import DetailsTab from "@/components/files/properties/DetailsTab";
import CopyButton from "@/components/files/properties/CopyButton";
import PropertyList, {
  type Property,
} from "@/components/files/properties/PropertyList";
import {
  commonParent,
  displayPath,
  kindOf,
  modeString,
  parentPath,
} from "@/components/files/properties/describe";
import useDirSize from "@/components/files/properties/useDirSize";
import useNumbers from "@/components/files/properties/useNumbers";
import { useAuthStore } from "@/stores/auth";
import { showError } from "@/stores/notifications";
import { filesize } from "@/utils";
import { enableThumbs } from "@/utils/constants";
import { removeLastDir } from "@/utils/url";
import { openFolder } from "@/views/files/navigation";

/** What the dialog describes. */
export interface PropertiesTarget {
  /** One item, or the several items of a selection. */
  items: ResourceBase[];
  /** The direct children of a folder whose listing is loaded. */
  counts?: { dirs: number; files: number };
}

type TabId = "general" | "details" | "checksums";

/** Whether the file is a zip archive, which the server can look into. */
const isZip = (item: ResourceBase, mime?: string) =>
  item.extension.toLowerCase() === ".zip" ||
  mime === "application/zip" ||
  mime === "application/x-zip-compressed";

/**
 * The properties of a file, a folder or a selection, like the Properties
 * dialog of Windows: name, type, where it is, size, dates and permissions,
 * and the checksums of a file. See docs/file-properties.md.
 */
export default function PropertiesDialog({
  items,
  counts,
  onClose,
}: PropertiesTarget & { onClose: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const theme = useTheme();
  const phone = useMediaQuery(theme.breakpoints.down("sm"));
  const user = useAuthStore((state) => state.user);
  const admin = user?.perm.admin === true;
  const canDownload = user?.perm.download === true;
  const dateFormat = user?.dateFormat === true;
  const titleId = useId();
  const tabsId = useId();
  const [tab, setTab] = useState<TabId>("general");
  // The tabs opened so far: a tab is rendered the first time it is opened,
  // and kept, so that a PDF is not read again on every visit.
  const [opened, setOpened] = useState<TabId[]>(["general"]);
  const [sums, setSums] = useState<Partial<Record<ChecksumAlg, string>>>({});
  const [pending, setPending] = useState<ChecksumAlg[]>([]);
  // What the server adds for one item: undefined while it loads, null if it
  // could not say.
  const [stat, setStat] = useState<ResourceProperties | null>();

  // The volume, for the root of the user's files.
  const [disk, setDisk] = useState<DiskUsage | null>();

  const single = items.length === 1 ? items[0] : undefined;
  const singleUrl = single?.url;
  const isRoot =
    single !== undefined && single.isDir && parentPath(single.path) === null;
  const singleKind = single === undefined ? undefined : kindOf(single);
  const singleFile =
    singleKind !== undefined &&
    singleKind !== "folder" &&
    singleKind !== "brokenLink";
  // What the content says needs the download permission, as on the server.
  // A PDF is read in the browser, so the server is not asked about it.
  const askDetails = singleFile && canDownload && singleKind !== "pdf";
  const [details, setDetails] = useState<ResourceDetails | null>();

  useEffect(() => {
    if (singleUrl === undefined) return;
    const controller = new AbortController();
    api.properties(singleUrl, controller.signal).then(setStat, () => {
      if (!controller.signal.aborted) setStat(null);
    });
    return () => controller.abort();
  }, [singleUrl]);

  useEffect(() => {
    if (!askDetails || singleUrl === undefined) return;
    const controller = new AbortController();
    api.details(singleUrl, controller.signal).then(setDetails, () => {
      if (!controller.signal.aborted) setDetails(null);
    });
    return () => controller.abort();
  }, [askDetails, singleUrl]);

  useEffect(() => {
    if (!isRoot || singleUrl === undefined) return;
    const controller = new AbortController();
    api.usage(singleUrl, controller.signal).then(setDisk, () => {
      if (!controller.signal.aborted) setDisk(null);
    });
    return () => controller.abort();
  }, [isRoot, singleUrl]);

  // The folders described are added up on the server as the dialog opens.
  const walk = useDirSize(
    items.filter((item) => item.isDir).map((item) => item.url)
  );
  // The Details tab is shown for the kinds of files that have details, and
  // for any other file the server found something to say about.
  const hasDetails =
    single !== undefined &&
    singleFile &&
    canDownload &&
    (singleKind === "image" ||
      singleKind === "text" ||
      singleKind === "pdf" ||
      isZip(single, stat?.mime) ||
      (details !== undefined &&
        details !== null &&
        Object.keys(details).some(
          // What the server cannot compute concerns only an admin.
          (key) => key !== "unavailable" || admin
        )));
  const tabs: TabId[] =
    single !== undefined && !single.isDir && canDownload
      ? hasDetails
        ? ["general", "details", "checksums"]
        : ["general", "checksums"]
      : ["general"];
  // A tab that is no longer offered falls back to General.
  const shownTab = tabs.includes(tab) ? tab : "general";
  const openTab = (id: TabId) => {
    setTab(id);
    setOpened((value) => (value.includes(id) ? value : [...value, id]));
  };

  const { number, sizeText } = useNumbers();
  const filesAndFolders = (files: number, dirs: number) =>
    t("properties.filesAndFolders", {
      files: t("properties.files", { count: files, n: number(files) }),
      folders: t("properties.folders", { count: dirs, n: number(dirs) }),
    });

  const calculate = (algo: ChecksumAlg) => {
    if (single === undefined) return;
    setPending((value) => [...value, algo]);
    api
      .checksum(single.url, algo)
      .then((sum) => setSums((value) => ({ ...value, [algo]: sum })), showError)
      .finally(() =>
        setPending((value) => value.filter((other) => other !== algo))
      );
  };

  const timeValue = (time: string) => (
    <time dateTime={time} title={fullTime(time)}>
      {humanTime(time, dateFormat)} ({humanTime(time, !dateFormat)})
    </time>
  );
  const idName = (id: number, name?: string) =>
    name === undefined ? String(id) : t("properties.idName", { name, id });

  const location = (path: string, url: string, name: string): Property => ({
    label: t("properties.location"),
    value: (
      <Link
        component="button"
        type="button"
        onClick={() => {
          onClose();
          openFolder(navigate, removeLastDir(url) + "/", name);
        }}
        sx={{ textAlign: "start", verticalAlign: "baseline" }}
      >
        {path}
      </Link>
    ),
    copy: <CopyButton text={path} label={t("properties.copyLocation")} />,
  });

  const symlinkRow = (link: ResourceProperties["symlink"]): Property => {
    const label = t("properties.symlink");
    if (link?.target !== undefined) {
      return {
        label,
        value: `→ ${link.target}`,
        copy: (
          <CopyButton text={link.target} label={t("properties.copyTarget")} />
        ),
      };
    }
    if (link?.outsideScope) {
      return { label, value: t("properties.outsideScope") };
    }
    if (link?.broken) {
      return { label, value: t("properties.missingTarget") };
    }
    return { label, value: t("properties.yes") };
  };

  const atLeast = (value: string) =>
    walk.partial || walk.failed ? t("properties.atLeast", { value }) : value;

  /** Stop while the folders are counted, and count again after. */
  const walkControl = walk.running ? (
    <Button size="small" onClick={walk.stop} sx={{ flexShrink: 0 }}>
      {t("properties.stop")}
    </Button>
  ) : walk.partial || walk.failed ? (
    <Button size="small" onClick={walk.restart} sx={{ flexShrink: 0 }}>
      {t("properties.countAgain")}
    </Button>
  ) : undefined;

  /** A size, with the bar of a count that is still running below it. */
  const countedSize = (text: string) => (
    <>
      {text}
      {walk.running && (
        <LinearProgress
          aria-label={t("properties.counting")}
          sx={{ mt: 0.75, minWidth: 120 }}
        />
      )}
    </>
  );

  /** What the count has to say beyond its numbers. */
  const walkNotes: string[] = [];
  if (walk.totals?.errors) {
    walkNotes.push(
      t("properties.unreadFolders", {
        count: walk.totals.errors,
        n: number(walk.totals.errors),
      })
    );
  }
  if (walk.timedOut) walkNotes.push(t("properties.timedOut"));
  if (walk.failed) {
    walkNotes.push(
      t(
        single !== undefined
          ? "properties.sizeFailed"
          : "properties.someSizesFailed"
      )
    );
  }

  /** Marks the first of `rows` as the start of a group. */
  const grouped = (rows: Property[]): Property[] =>
    rows.map((row, index) =>
      index === 0 ? { ...row, startsGroup: true } : row
    );

  let header: { icon: React.ReactNode; name: string; subtitle: string };
  const properties: Property[] = [];

  if (single !== undefined) {
    const kind = kindOf(single);
    const typeName = t(`properties.types.${kind}`);
    const path = displayPath(single.path);
    const parent = parentPath(single.path);
    const icon = <FileIcon item={single} sx={{ fontSize: 48 }} />;
    header = {
      icon:
        kind === "image" && enableThumbs && canDownload ? (
          <Thumbnail
            item={single}
            fallback={icon}
            sx={{ width: 48, height: 48 }}
          />
        ) : (
          icon
        ),
      name: single.name || path,
      subtitle: [
        !single.isDir && single.extension
          ? t("properties.typeWithExtension", {
              type: typeName,
              extension: single.extension,
            })
          : typeName,
        stat?.mime,
      ]
        .filter(Boolean)
        .join(" · "),
    };

    if (parent !== null) {
      properties.push(location(parent, single.url, single.name));
    }
    properties.push({
      label: t("properties.fullPath"),
      value: path,
      copy: <CopyButton text={path} label={t("properties.copyPath")} />,
    });
    if (single.isSymlink) {
      properties.push(symlinkRow(stat?.symlink));
    }

    const sizes: Property[] = [];
    const totals = walk.totals;
    if (single.isDir) {
      if (totals !== undefined || walk.running) {
        sizes.push({
          label: t("properties.size"),
          value: countedSize(
            totals === undefined ? "…" : atLeast(sizeText(totals.size))
          ),
          copy: walkControl,
        });
      } else if (walkControl !== undefined) {
        sizes.push({
          label: t("properties.size"),
          value: "—",
          copy: walkControl,
        });
      }
      if (totals?.sizeOnDisk !== undefined) {
        const onDisk = sizeText(totals.sizeOnDisk);
        sizes.push({
          label: t("properties.sizeOnDisk"),
          value: totals.approx
            ? t("properties.approximate", { value: onDisk })
            : atLeast(onDisk),
        });
      }
    } else if (kind !== "brokenLink") {
      sizes.push({ label: t("properties.size"), value: sizeText(single.size) });
      if (stat?.sizeOnDisk !== undefined) {
        sizes.push({
          label: t("properties.sizeOnDisk"),
          value: sizeText(stat.sizeOnDisk),
        });
      }
    }
    const children =
      counts ??
      (stat?.numDirs !== undefined && stat.numFiles !== undefined
        ? { dirs: stat.numDirs, files: stat.numFiles }
        : undefined);
    if (single.isDir && totals !== undefined) {
      sizes.push({
        label: t("properties.contents"),
        value: atLeast(filesAndFolders(totals.files, totals.dirs)),
      });
    } else if (single.isDir && children !== undefined) {
      // Until the count reports, what is directly inside.
      sizes.push({
        label: t("properties.contents"),
        value: t("properties.directlyInside", {
          contents: filesAndFolders(children.files, children.dirs),
        }),
      });
    }
    if (isRoot && disk && disk.total > 0) {
      sizes.push({
        label: t("properties.freeSpace"),
        value: t("properties.freeOfTotal", {
          free: filesize(disk.total - disk.used),
          total: filesize(disk.total),
        }),
      });
    }
    const resolution = single.resolution ?? stat?.resolution;
    if (resolution !== undefined) {
      sizes.push({
        label: t("properties.resolution"),
        value: `${resolution.width} × ${resolution.height}`,
      });
    }
    properties.push(...grouped(sizes));

    const times: [string, string | undefined][] = [
      [t("properties.created"), stat?.created],
      [t("properties.modified"), single.modified],
      [t("properties.accessed"), stat?.accessed],
      [t("properties.changed"), stat?.changed],
    ];
    properties.push(
      ...grouped(
        times.flatMap(([label, time]) =>
          time === undefined ? [] : [{ label, value: timeValue(time) }]
        )
      )
    );

    const attributes: Property[] = [
      {
        label: t("properties.permissions"),
        value: (
          <Box component="code" sx={{ fontSize: "0.875em" }}>
            {modeString(stat?.mode ?? single.mode, single.isDir)}
          </Box>
        ),
      },
    ];
    if (!single.isDir && stat?.links !== undefined && stat.links > 1) {
      attributes.push({
        label: t("properties.links"),
        value: number(stat.links),
      });
    }
    if (stat?.owner !== undefined) {
      attributes.push(
        {
          label: t("properties.owner"),
          value: idName(stat.owner.uid, stat.owner.user),
        },
        {
          label: t("properties.group"),
          value: idName(stat.owner.gid, stat.owner.group),
        }
      );
    }
    properties.push(...grouped(attributes));
  } else {
    const dirs = items.filter((item) => item.isDir);
    const files = items.filter((item) => !item.isDir);
    header = {
      icon: <FileCopyIcon sx={{ fontSize: 48 }} color="action" />,
      name: t("properties.items", {
        count: items.length,
        n: number(items.length),
      }),
      subtitle: filesAndFolders(files.length, dirs.length),
    };

    const parent = commonParent(items.map((item) => item.path));
    if (parent !== null) {
      properties.push(location(parent, items[0].url, items[0].name));
    } else {
      properties.push({
        label: t("properties.location"),
        value: t("properties.severalFolders"),
      });
    }
    // The files are summed from the listing at once; the folders are
    // added as their counts come in.
    const total =
      files.reduce((sum, item) => sum + item.size, 0) +
      (walk.totals?.size ?? 0);
    properties.push({
      startsGroup: true,
      label: t("properties.size"),
      value: countedSize(
        dirs.length > 0 ? atLeast(sizeText(total)) : sizeText(total)
      ),
      copy: walkControl,
    });
  }

  const panel = (id: TabId) =>
    tabs.length > 1
      ? {
          role: "tabpanel",
          id: `${tabsId}-${id}-panel`,
          "aria-labelledby": `${tabsId}-${id}`,
          hidden: shownTab !== id,
        }
      : {};

  return (
    <Dialog
      open
      fullWidth
      maxWidth="sm"
      fullScreen={phone}
      onClose={onClose}
      aria-labelledby={titleId}
    >
      <DialogTitle id={titleId}>{t("properties.title")}</DialogTitle>
      <DialogContent sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 2 }}>
          <Box
            sx={{
              display: "flex",
              flexShrink: 0,
              color: "text.secondary",
            }}
          >
            {header.icon}
          </Box>
          <Box sx={{ minWidth: 0, flexGrow: 1 }}>
            <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
              <Typography
                variant="h6"
                component="p"
                sx={{ overflowWrap: "anywhere", minWidth: 0 }}
              >
                {header.name}
              </Typography>
              {single !== undefined && single.name !== "" && (
                <CopyButton
                  text={single.name}
                  label={t("properties.copyName")}
                />
              )}
            </Box>
            <Typography variant="body2" sx={{ color: "text.secondary" }}>
              {header.subtitle}
            </Typography>
          </Box>
        </Box>
        {tabs.length > 1 ? (
          <Tabs
            value={shownTab}
            onChange={(_, value: TabId) => openTab(value)}
            sx={{ borderBottom: 1, borderColor: "divider" }}
          >
            {tabs.map((id) => (
              <Tab
                key={id}
                value={id}
                id={`${tabsId}-${id}`}
                aria-controls={`${tabsId}-${id}-panel`}
                label={t(`properties.${id}`)}
              />
            ))}
          </Tabs>
        ) : (
          <Divider />
        )}
        <Box {...panel("general")}>
          <PropertyList properties={properties} />
          {[
            ...walkNotes,
            ...(stat === null ? [t("properties.loadFailed")] : []),
          ].map((note) => (
            <Typography
              key={note}
              variant="body2"
              sx={{ mt: 2, color: "text.secondary" }}
            >
              {note}
            </Typography>
          ))}
        </Box>
        {single !== undefined &&
          tabs.includes("details") &&
          opened.includes("details") && (
            <Box {...panel("details")}>
              <DetailsTab
                details={details}
                pdfURL={
                  singleKind === "pdf"
                    ? api.getDownloadURL(single, true)
                    : undefined
                }
              />
            </Box>
          )}
        {tabs.includes("checksums") && (
          <Box {...panel("checksums")}>
            <ChecksumsTab
              sums={sums}
              pending={pending}
              onCalculate={calculate}
            />
          </Box>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t("buttons.ok")}</Button>
      </DialogActions>
    </Dialog>
  );
}
