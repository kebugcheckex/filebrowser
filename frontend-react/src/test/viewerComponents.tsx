import type { ViewerProps } from "@/viewers/types";

/** An image viewer that gives up when its image does not load. */
export function TestImage({ file, onFail }: ViewerProps) {
  return (
    <img
      src={file.inlineURL}
      alt={file.resource.name}
      onError={() => onFail()}
    />
  );
}

/** A viewer that throws while it renders. */
export function Boom(): never {
  throw new Error("boom");
}
