import { useId, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import Divider from "@mui/material/Divider";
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

type TabId = "general" | "checksums";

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
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const theme = useTheme();
  const phone = useMediaQuery(theme.breakpoints.down("sm"));
  const user = useAuthStore((state) => state.user);
  const canDownload = user?.perm.download === true;
  const dateFormat = user?.dateFormat === true;
  const titleId = useId();
  const tabsId = useId();
  const [tab, setTab] = useState<TabId>("general");
  const [sums, setSums] = useState<Partial<Record<ChecksumAlg, string>>>({});
  const [pending, setPending] = useState<ChecksumAlg[]>([]);

  const single = items.length === 1 ? items[0] : undefined;
  const tabs: TabId[] =
    single !== undefined && !single.isDir && canDownload
      ? ["general", "checksums"]
      : ["general"];

  const number = (value: number) =>
    new Intl.NumberFormat(i18n.language).format(value);
  const bytes = (size: number) =>
    t("properties.bytes", { count: size, n: number(size) });
  const sizeText = (size: number) =>
    size < 1024 ? bytes(size) : `${filesize(size)} (${bytes(size)})`;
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
      subtitle:
        !single.isDir && single.extension
          ? t("properties.typeWithExtension", {
              type: typeName,
              extension: single.extension,
            })
          : typeName,
    };

    if (parent !== null) {
      properties.push(location(parent, single.url, single.name));
    }
    properties.push({
      label: t("properties.fullPath"),
      value: path,
      copy: <CopyButton text={path} label={t("properties.copyPath")} />,
    });
    if (!single.isDir && kind !== "brokenLink") {
      properties.push({
        label: t("properties.size"),
        value: sizeText(single.size),
      });
    }
    if (single.isDir && counts !== undefined) {
      properties.push({
        label: t("properties.contents"),
        value: filesAndFolders(counts.files, counts.dirs),
      });
    }
    if (single.resolution !== undefined) {
      properties.push({
        label: t("properties.resolution"),
        value: `${single.resolution.width} × ${single.resolution.height}`,
      });
    }
    properties.push({
      label: t("properties.modified"),
      value: (
        <time dateTime={single.modified} title={fullTime(single.modified)}>
          {humanTime(single.modified, dateFormat)} (
          {humanTime(single.modified, !dateFormat)})
        </time>
      ),
    });
    properties.push({
      label: t("properties.permissions"),
      value: (
        <Box component="code" sx={{ fontSize: "0.875em" }}>
          {modeString(single.mode, single.isDir)}
        </Box>
      ),
    });
    if (single.isSymlink) {
      properties.push({
        label: t("properties.symlink"),
        value: t("properties.yes"),
      });
    }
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
    const total = files.reduce((sum, item) => sum + item.size, 0);
    properties.push({
      label: t("properties.size"),
      value: (
        <>
          {sizeText(total)}
          {dirs.length > 0 && (
            <Typography
              component="span"
              variant="body2"
              sx={{ display: "block", color: "text.secondary" }}
            >
              {t("properties.foldersNotCounted")}
            </Typography>
          )}
        </>
      ),
    });
  }

  const panel = (id: TabId) =>
    tabs.length > 1
      ? {
          role: "tabpanel",
          id: `${tabsId}-${id}-panel`,
          "aria-labelledby": `${tabsId}-${id}`,
          hidden: tab !== id,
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
            value={tab}
            onChange={(_, value: TabId) => setTab(value)}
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
        </Box>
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
