import { useState, type ReactNode } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import Chip from "@mui/material/Chip";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogContentText from "@mui/material/DialogContentText";
import DialogTitle from "@mui/material/DialogTitle";
import FormControlLabel from "@mui/material/FormControlLabel";
import List from "@mui/material/List";
import ListItemButton from "@mui/material/ListItemButton";
import ListItemIcon from "@mui/material/ListItemIcon";
import ListItemText from "@mui/material/ListItemText";
import Typography from "@mui/material/Typography";
import ChecklistIcon from "@mui/icons-material/Checklist";
import DoneAllIcon from "@mui/icons-material/DoneAll";
import FolderCopyIcon from "@mui/icons-material/FolderCopy";
import ReplayIcon from "@mui/icons-material/Replay";
import UndoIcon from "@mui/icons-material/Undo";
import { useTranslation } from "react-i18next";
import dayjs from "@/utils/dayjs";
import { filesize } from "@/utils";

type Side = "origin" | "dest";

const humanSize = (size: number | undefined) =>
  size === undefined ? "—" : filesize(size);

const humanTime = (modified: string | number | undefined) =>
  modified === undefined ? "—" : dayjs(modified).format("L LT");

/**
 * Asks what to do with the files that already exist at the destination, like
 * ResolveConflict.vue: one choice for all of them, or a choice per file. An
 * upload cannot keep both versions, so it offers no "rename all".
 *
 * Mount it when there is something to resolve. onConfirm gets the conflicts
 * with `checked` set to the sides to keep.
 */
export default function ConflictDialog({
  conflicts,
  isUploadAction = false,
  onConfirm,
  onCancel,
}: {
  conflicts: ConflictingResource[];
  isUploadAction?: boolean;
  onConfirm: (result: ConflictingResource[]) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const [items, setItems] = useState(() =>
    conflicts.map((item) => ({ ...item, checked: [...item.checked] }))
  );
  const [personalized, setPersonalized] = useState(false);

  const resolveAll = (checked: Side[]) =>
    onConfirm(items.map((item) => ({ ...item, checked: [...checked] })));

  // Overwrite what the server has less of, as if an earlier upload of it
  // stopped halfway, and skip the rest.
  const resume = () =>
    onConfirm(
      items.map((item) => ({
        ...item,
        checked: item.isSmallerOnServer ? ["origin"] : ["dest"],
      }))
    );

  const allChecked = (side: Side) =>
    items.every((item) => item.checked.includes(side));

  // Same as toogleCheckAll in ResolveConflict.vue: checking adds the side to
  // every file, and unchecking leaves only the other side.
  const toggleAll = (side: Side, checked: boolean) =>
    setItems((value) =>
      value.map((item) => {
        if (!item.checked.includes(side)) {
          return checked ? { ...item, checked: [...item.checked, side] } : item;
        }
        return checked
          ? item
          : { ...item, checked: [side === "dest" ? "origin" : "dest"] };
      })
    );

  const toggle = (index: number, side: Side, checked: boolean) =>
    setItems((value) =>
      value.map((item, i) =>
        i !== index
          ? item
          : {
              ...item,
              checked: checked
                ? [...item.checked.filter((s) => s !== side), side]
                : item.checked.filter((s) => s !== side),
            }
      )
    );

  const outcome = (checked: string[]): ReactNode => {
    if (checked.length === 2) {
      return isUploadAction ? (
        <Chip size="small" color="error" label={t("prompts.forbiddenError")} />
      ) : (
        <Chip size="small" color="warning" label={t("prompts.rename")} />
      );
    }
    if (checked.length === 1 && checked[0] === "origin") {
      return (
        <Chip size="small" color="success" label={t("prompts.override")} />
      );
    }
    return <Chip size="small" color="info" label={t("prompts.skip")} />;
  };

  const choices: {
    icon: ReactNode;
    label: string;
    secondary?: string;
    onClick: () => void;
  }[] = [
    {
      icon: <DoneAllIcon />,
      label: t("buttons.overrideAll"),
      onClick: () => resolveAll(["origin"]),
    },
    ...(isUploadAction
      ? []
      : [
          {
            icon: <FolderCopyIcon />,
            label: t("buttons.renameAll"),
            onClick: () => resolveAll(["origin", "dest"]),
          },
        ]),
    {
      icon: <UndoIcon />,
      label: t("buttons.skipAll"),
      onClick: () => resolveAll(["dest"]),
    },
    {
      icon: <ReplayIcon />,
      label: t("buttons.resumeTransfer"),
      secondary: t("buttons.resumeTransferTooltip"),
      onClick: resume,
    },
    {
      icon: <ChecklistIcon />,
      label: t("buttons.singleDecision"),
      onClick: () => setPersonalized(true),
    },
  ];

  const sideLabel = (side: Side) =>
    side === "dest"
      ? t("prompts.filesInDest")
      : isUploadAction
        ? t("prompts.uploadingFiles")
        : t("prompts.filesInOrigin");

  return (
    <Dialog open onClose={onCancel} fullWidth maxWidth="sm">
      <DialogTitle>
        {personalized
          ? t("prompts.resolveConflict")
          : t("prompts.replaceOrSkip")}
      </DialogTitle>
      <DialogContent>
        {personalized ? (
          <>
            {!isUploadAction && (
              <DialogContentText sx={{ mb: 1 }}>
                {t("prompts.singleConflictResolve")}
              </DialogContentText>
            )}
            <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr" }}>
              {(["origin", "dest"] as const).map((side) => (
                <FormControlLabel
                  key={side}
                  label={sideLabel(side)}
                  control={
                    <Checkbox
                      checked={allChecked(side)}
                      onChange={(event) =>
                        toggleAll(side, event.target.checked)
                      }
                    />
                  }
                />
              ))}
            </Box>
            <Box component="ul" sx={{ m: 0, p: 0, listStyle: "none" }}>
              {items.map((item, index) => (
                <Box
                  component="li"
                  key={item.index}
                  aria-label={item.name}
                  sx={{ borderTop: 1, borderColor: "divider", py: 1 }}
                >
                  <Box
                    sx={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 1,
                    }}
                  >
                    <Typography variant="body2" noWrap title={item.name}>
                      {item.name}
                    </Typography>
                    {outcome(item.checked)}
                  </Box>
                  <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr" }}>
                    {(["origin", "dest"] as const).map((side) => (
                      <Box
                        key={side}
                        sx={{ display: "flex", alignItems: "center", gap: 1 }}
                      >
                        <Checkbox
                          checked={item.checked.includes(side)}
                          onChange={(event) =>
                            toggle(index, side, event.target.checked)
                          }
                          slotProps={{
                            input: {
                              "aria-label": `${sideLabel(side)}: ${item.name}`,
                            },
                          }}
                        />
                        <Box>
                          <Typography variant="body2">
                            {humanTime(item[side].lastModified)}
                          </Typography>
                          <Typography variant="body2" color="text.secondary">
                            {humanSize(item[side].size)}
                          </Typography>
                        </Box>
                      </Box>
                    ))}
                  </Box>
                </Box>
              ))}
            </Box>
          </>
        ) : (
          <>
            <DialogContentText>
              {t("prompts.fastConflictResolve", { count: items.length })}
            </DialogContentText>
            <List>
              {choices.map((choice) => (
                <ListItemButton key={choice.label} onClick={choice.onClick}>
                  <ListItemIcon>{choice.icon}</ListItemIcon>
                  <ListItemText
                    primary={choice.label}
                    secondary={choice.secondary}
                  />
                </ListItemButton>
              ))}
            </List>
          </>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onCancel}>{t("buttons.cancel")}</Button>
        {personalized && (
          <Button variant="contained" onClick={() => onConfirm(items)}>
            {t("buttons.ok")}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}
