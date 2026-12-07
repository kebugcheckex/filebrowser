import { useEffect, useMemo, useState, type KeyboardEvent } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import Typography from "@mui/material/Typography";
import SentimentDissatisfiedIcon from "@mui/icons-material/SentimentDissatisfied";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import FileIcon from "@/components/files/FileIcon";
import { fullTime, humanSize, humanTime } from "@/components/files/format";
import { belowToolbar } from "@/components/stickyOffsets";
import { usePreferencesStore } from "@/stores/preferences";
import { clickOpens, clickSelection } from "@/views/files/selection";

/** How many rows show at first, and how many more each "+" click adds. */
export const SHARE_PAGE_SIZE = 100;

const hideOnPhone = { display: { xs: "none", sm: "table-cell" } };

/**
 * The read-only listing of a shared folder, like the listing in Share.vue:
 * a click selects, Ctrl or Cmd and Shift add to the selection, a double
 * click or Enter opens. With checkboxes shown, a click opens instead.
 * Folders come first, as in the files listing.
 */
export default function ShareListing({
  req,
  selected,
  onSelect,
}: {
  req: Resource;
  selected: number[];
  onSelect: (selected: number[]) => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [limit, setLimit] = useState(SHARE_PAGE_SIZE);
  const checkboxes = usePreferencesStore((state) => state.showCheckboxes);
  const items = useMemo(
    () => [
      ...req.items.filter((item) => item.isDir),
      ...req.items.filter((item) => !item.isDir),
    ],
    [req.items]
  );
  const order = useMemo(() => items.map((item) => item.index), [items]);

  // Escape clears the selection, as in Share.vue.
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") onSelect([]);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onSelect]);

  if (items.length === 0) {
    return (
      <Box
        component="h2"
        sx={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 2,
          mt: 8,
          px: 2,
          color: "text.secondary",
        }}
      >
        <SentimentDissatisfiedIcon sx={{ fontSize: 64 }} />
        <Typography variant="h5" component="span">
          {t("files.lonely")}
        </Typography>
      </Box>
    );
  }

  const toggle = (index: number) =>
    onSelect(
      selected.includes(index)
        ? selected.filter((i) => i !== index)
        : [...selected, index]
    );

  const open = (item: ResourceItem) => void navigate(item.url);

  const onKeyDown = (event: KeyboardEvent, item: ResourceItem) => {
    if (event.key === "Enter") {
      event.preventDefault();
      open(item);
    } else if (event.key === " ") {
      event.preventDefault();
      if (event.ctrlKey || event.metaKey) {
        toggle(item.index);
      } else {
        onSelect(
          selected.length === 1 && selected[0] === item.index
            ? []
            : [item.index]
        );
      }
    }
  };

  return (
    <>
      <Table stickyHeader size="small" aria-label={t("files.files")}>
        <TableHead>
          <TableRow
            sx={{ "& th": { whiteSpace: "nowrap", top: belowToolbar } }}
          >
            {checkboxes && (
              <TableCell padding="checkbox">
                <Checkbox
                  size="small"
                  checked={selected.length === items.length}
                  indeterminate={
                    selected.length > 0 && selected.length < items.length
                  }
                  onChange={(event) =>
                    onSelect(event.target.checked ? order : [])
                  }
                  slotProps={{
                    input: { "aria-label": t("buttons.selectAll") },
                  }}
                />
              </TableCell>
            )}
            <TableCell>{t("files.name")}</TableCell>
            <TableCell align="right" sx={{ width: "8em" }}>
              {t("files.size")}
            </TableCell>
            <TableCell sx={{ width: "12em", ...hideOnPhone }}>
              {t("files.lastModified")}
            </TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {items.slice(0, limit).map((item) => (
            <TableRow
              key={item.name}
              hover
              tabIndex={0}
              aria-selected={selected.includes(item.index)}
              selected={selected.includes(item.index)}
              onClick={(event) => {
                if (clickOpens(event, { checkboxes, singleClick: false })) {
                  open(item);
                  return;
                }
                onSelect(
                  clickSelection(selected, order, item.index, {
                    toggle: event.ctrlKey || event.metaKey,
                    range: event.shiftKey,
                  })
                );
              }}
              onKeyDown={(event) => onKeyDown(event, item)}
              sx={{ cursor: "pointer", userSelect: "none" }}
            >
              {checkboxes && (
                <TableCell padding="checkbox">
                  <Checkbox
                    size="small"
                    checked={selected.includes(item.index)}
                    onClick={(event) => event.stopPropagation()}
                    onChange={() => toggle(item.index)}
                    tabIndex={-1}
                    slotProps={{
                      input: {
                        "aria-label": `${t("buttons.select")} ${item.name}`,
                      },
                    }}
                  />
                </TableCell>
              )}
              <TableCell sx={{ maxWidth: 0, width: "100%" }}>
                <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
                  <FileIcon
                    item={item}
                    fontSize="small"
                    color={item.isDir ? "primary" : "action"}
                  />
                  <Typography variant="body2" noWrap title={item.name}>
                    {item.name}
                  </Typography>
                </Box>
              </TableCell>
              <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>
                {humanSize(item)}
              </TableCell>
              <TableCell sx={{ whiteSpace: "nowrap", ...hideOnPhone }}>
                <time dateTime={item.modified} title={fullTime(item.modified)}>
                  {humanTime(item.modified, false)}
                </time>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {limit < items.length && (
        <Box sx={{ display: "flex", justifyContent: "center", p: 1 }}>
          <Button onClick={() => setLimit((value) => value + SHARE_PAGE_SIZE)}>
            + {items.length - limit}
          </Button>
        </Box>
      )}
    </>
  );
}
