import { useRef, useState, type ChangeEvent } from "react";
import IconButton from "@mui/material/IconButton";
import ListItemIcon from "@mui/material/ListItemIcon";
import ListItemText from "@mui/material/ListItemText";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Tooltip from "@mui/material/Tooltip";
import FileUploadIcon from "@mui/icons-material/FileUpload";
import FolderIcon from "@mui/icons-material/Folder";
import InsertDriveFileIcon from "@mui/icons-material/InsertDriveFile";
import { useTranslation } from "react-i18next";
import { inputFiles } from "@/utils/upload";

/** The upload button with its file and folder choices, like Upload.vue. */
export default function UploadButton({
  onFiles,
}: {
  onFiles: (files: UploadList) => void;
}) {
  const { t } = useTranslation();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);

  const pick = (input: HTMLInputElement | null) => {
    setAnchor(null);
    input?.click();
  };

  const onChange = (event: ChangeEvent<HTMLInputElement>) => {
    const { files } = event.target;
    const list = files === null ? [] : inputFiles(files);
    // Lets the user pick the same files again.
    event.target.value = "";
    if (list.length > 0) onFiles(list);
  };

  return (
    <>
      <Tooltip title={t("buttons.upload")}>
        <IconButton
          aria-label={t("buttons.upload")}
          aria-haspopup="menu"
          onClick={(event) => setAnchor(event.currentTarget)}
        >
          <FileUploadIcon />
        </IconButton>
      </Tooltip>
      <Menu
        anchorEl={anchor}
        open={anchor !== null}
        onClose={() => setAnchor(null)}
      >
        <MenuItem onClick={() => pick(fileInput.current)}>
          <ListItemIcon>
            <InsertDriveFileIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText>{t("buttons.file")}</ListItemText>
        </MenuItem>
        <MenuItem onClick={() => pick(folderInput.current)}>
          <ListItemIcon>
            <FolderIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText>{t("buttons.folder")}</ListItemText>
        </MenuItem>
      </Menu>
      <input
        ref={fileInput}
        type="file"
        multiple
        hidden
        data-testid="upload-files"
        onChange={onChange}
      />
      <input
        ref={(element) => {
          folderInput.current = element;
          // React has no prop for it, and TypeScript no attribute type.
          if (element !== null) element.webkitdirectory = true;
        }}
        type="file"
        multiple
        hidden
        data-testid="upload-folder"
        onChange={onChange}
      />
    </>
  );
}
