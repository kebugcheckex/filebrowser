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

/**
 * GET /api/details (files/details): what a file's content says about it.
 * At most one section is present; none means there is nothing to say.
 */
interface ResourceDetails {
  image?: ImageDetails;
  media?: MediaDetails;
  text?: TextDetails;
  archive?: ArchiveDetails;
  /** Details that apply but the server cannot compute, such as "media" without ffprobe. */
  unavailable?: string[];
}

/** What ffprobe says about an audio or video file. */
interface MediaDetails {
  /** Seconds. */
  duration?: number;
  /** ffprobe's demuxer names, such as "mov,mp4,m4a,3gp,3g2,mj2". */
  container?: string;
  /** Bits per second. */
  bitRate?: number;
  streams: MediaStreamDetails[];
  tags?: {
    title?: string;
    artist?: string;
    album?: string;
    date?: string;
    track?: string;
  };
  chapters?: number;
}

interface MediaStreamDetails {
  /** "video", "audio", "subtitle", "data" or "attachment". */
  kind: string;
  codec?: string;
  profile?: string;
  width?: number;
  height?: number;
  /** A fraction, such as "30000/1001". */
  frameRate?: string;
  pixelFormat?: string;
  bitRate?: number;
  channels?: number;
  channelLayout?: string;
  /** Hz. */
  sampleRate?: number;
  /** An ISO 639-2 code, such as "eng". */
  language?: string;
  /** A picture attached to the file, such as an album cover. */
  cover?: boolean;
}

interface ImageDetails {
  width?: number;
  height?: number;
  format?: string;
  colorModel?: string;
  exif?: {
    make?: string;
    model?: string;
    lens?: string;
    /** The camera's clock, as 2006-01-02T15:04:05 without a zone. */
    taken?: string;
    /** Seconds, as "1/250" or "2.5". */
    exposure?: string;
    fNumber?: number;
    iso?: number;
    /** Millimeters. */
    focalLength?: number;
    /** The EXIF orientation, 1 to 8. */
    orientation?: number;
    gps?: { lat: number; lon: number; alt?: number };
  };
}

interface TextDetails {
  lines: number;
  lineEnding?: "lf" | "crlf" | "cr" | "mixed";
  bom: boolean;
  encoding?: "ascii" | "utf-8" | "utf-16le" | "utf-16be";
  /** Only the first 10 MiB were read, so `lines` is a lower bound. */
  truncated: boolean;
}

interface ArchiveDetails {
  format: string;
  entries: number;
  /** What the entries claim; nothing is decompressed. */
  uncompressedSize: number;
  encrypted: boolean;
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
