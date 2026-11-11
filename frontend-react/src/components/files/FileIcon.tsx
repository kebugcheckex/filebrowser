import AudioFileIcon from "@mui/icons-material/AudioFile";
import DescriptionIcon from "@mui/icons-material/Description";
import FolderIcon from "@mui/icons-material/Folder";
import ImageIcon from "@mui/icons-material/Image";
import InsertDriveFileIcon from "@mui/icons-material/InsertDriveFile";
import LinkOffIcon from "@mui/icons-material/LinkOff";
import MovieIcon from "@mui/icons-material/Movie";
import PictureAsPdfIcon from "@mui/icons-material/PictureAsPdf";
import type { SvgIconProps } from "@mui/material/SvgIcon";

/** The icon for a resource, by the type the server lists it with. */
export default function FileIcon({
  item,
  ...props
}: { item: Pick<ResourceBase, "isDir" | "type"> } & SvgIconProps) {
  if (item.isDir) return <FolderIcon {...props} />;
  // invalid_link (a broken symlink) is missing from ResourceType.
  switch (item.type as string) {
    case "image":
      return <ImageIcon {...props} />;
    case "video":
      return <MovieIcon {...props} />;
    case "audio":
      return <AudioFileIcon {...props} />;
    case "pdf":
      return <PictureAsPdfIcon {...props} />;
    case "text":
    case "textImmutable":
      return <DescriptionIcon {...props} />;
    case "invalid_link":
      return <LinkOffIcon {...props} />;
    default:
      return <InsertDriveFileIcon {...props} />;
  }
}
