interface ResourceBase {
  path: string;
  name: string;
  size: number;
  extension: string;
  modified: string; // ISO 8601 datetime
  mode: number;
  isDir: boolean;
  isSymlink: boolean;
  type: ResourceType;
  url: string;
  /** Set by the server for images it can measure (files.ImageResolution). */
  resolution?: { width: number; height: number };
}

/** GET /api/properties (files.Properties): what a stat adds to the listing. */
interface ResourceProperties {
  path: string;
  name: string;
  isDir: boolean;
  isSymlink: boolean;
  type: ResourceType;
  mime?: string;
  size: number;
  sizeOnDisk?: number;
  modified: string;
  created?: string;
  accessed?: string;
  changed?: string;
  mode: number;
  links?: number;
  /** Where a link points, as a path in the user's files when it may say. */
  symlink?: { target?: string; outsideScope?: boolean; broken?: boolean };
  /** Only for admins. */
  owner?: { uid: number; user?: string; gid: number; group?: string };
  numDirs?: number;
  numFiles?: number;
  resolution?: { width: number; height: number };
}

interface Resource extends ResourceBase {
  items: ResourceItem[];
  numDirs: number;
  numFiles: number;
  sorting: Sorting;
  hash?: string;
  token?: string;
  index: number;
  subtitles?: string[];
  content?: string;
  rawContent?: ArrayBuffer;
}

interface ResourceItem extends ResourceBase {
  index: number;
  subtitles?: string[];
}

type ResourceType =
  | "dir"
  | "video"
  | "audio"
  | "image"
  | "pdf"
  | "text"
  | "blob"
  | "textImmutable";

type DownloadFormat =
  "zip" | "tar" | "targz" | "tarbz2" | "tarxz" | "tarlz4" | "tarsz" | null;

interface ClipItem {
  from: string;
  name: string;
  size?: number;
  isDir?: boolean;
  modified?: string;
}

interface BreadCrumb {
  name: string;
  url: string;
}

interface ConflictingItem {
  lastModified: number | string | undefined;
  size: number | undefined;
}

interface ConflictingResource {
  index: number;
  name: string;
  origin: ConflictingItem;
  dest: ConflictingItem;
  checked: Array<"origin" | "dest", "origin-resume">;
  isSmallerOnServer?: boolean;
}

interface CsvData {
  headers: string[];
  rows: string[][];
}

interface RecursiveEntry {
  path: string;
  name: string;
  size: number;
  modified: string;
  isDir: boolean;
}

/** One line of GET /api/dirsize: the totals of a folder walk so far. */
interface DirSize {
  files: number;
  dirs: number;
  size: number;
  /** Missing where the server's platform does not say. */
  sizeOnDisk?: number;
  /** Folders that could not be read. */
  errors?: number;
  /** Some hard links may be counted twice in sizeOnDisk. */
  approx?: boolean;
  /** The last line. A stream that ends without it was cut off. */
  done?: boolean;
  /** The server stopped the walk at its time limit. */
  timedOut?: boolean;
}

/** GET /api/usage: the volume a folder is on. */
interface DiskUsage {
  total: number;
  used: number;
}
