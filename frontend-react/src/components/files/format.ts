import dayjs from "@/utils/dayjs";
import { filesize } from "@/utils";

// The size and date texts of frontend/src/components/files/ListingItem.vue.

export function humanSize(item: Pick<ResourceBase, "isDir" | "size" | "type">) {
  if (item.isDir) return "—";
  // The server lists a broken symlink with this type, which ResourceType
  // does not include.
  return (item.type as string) == "invalid_link"
    ? "invalid link"
    : filesize(item.size);
}

export function humanTime(modified: string, dateFormat: boolean) {
  if (dateFormat) {
    return dayjs(modified).format("L LT");
  }
  return dayjs(modified).fromNow();
}

export function fullTime(modified: string) {
  return dayjs(modified).format("LLL");
}
