// Copied from frontend/src/types/upload.d.ts, without the Vue store's Upload.

/** A file or folder the user picked or dropped, before it is queued. */
interface UploadEntry {
  name: string;
  size: number;
  isDir: boolean;
  /** The path relative to the destination for folder uploads and drops. */
  fullPath?: string;
  to?: string;
  file?: File;
  overwrite?: boolean;
}

type UploadList = UploadEntry[];

/** What the upload queue needs to send one entry. */
interface UploadRequest {
  /** The `/files/...` URL to upload to, encoded. Folders end with "/". */
  path: string;
  name: string;
  file: File | null;
  overwrite: boolean;
  type: ResourceType;
}
