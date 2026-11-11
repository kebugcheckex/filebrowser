import type { ViewerEntry } from "@/viewers/types";
import { Boom, TestImage } from "./viewerComponents";

/**
 * A registry for tests, which mock @/viewers/registry with this module: an
 * image viewer that gives up when its image does not load, a viewer whose
 * chunk does not load, and one that throws while it renders.
 */
export const viewers: readonly ViewerEntry[] = [
  {
    id: "test-text",
    extensions: [".ts"],
    load: () => Promise.resolve({ default: TestImage }),
  },
  {
    id: "test-image",
    extensions: [".png"],
    types: ["image"],
    load: () => Promise.resolve({ default: TestImage }),
  },
  {
    id: "test-bad",
    extensions: [".bad"],
    load: () => Promise.reject(new Error("chunk failed")),
  },
  {
    id: "test-boom",
    extensions: [".boom"],
    load: () => Promise.resolve({ default: Boom }),
  },
];
