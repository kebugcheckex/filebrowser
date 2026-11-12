import type { ViewerProps } from "@/viewers/types";

/**
 * An image viewer that gives up when its image does not load, with buttons
 * for the slideshow of the files around it that the same viewer shows.
 */
export function TestImage({ file, onFail, siblings }: ViewerProps) {
  return (
    <>
      <img
        src={file.inlineURL}
        alt={file.resource.name}
        onError={() => onFail()}
      />
      {siblings !== undefined && (
        <>
          <span>next: {siblings.next?.resource.name ?? "none"}</span>
          <button onClick={() => siblings.setSlideshow(!siblings.slideshow)}>
            {siblings.slideshow ? "Stop slideshow" : "Start slideshow"}
          </button>
          <button onClick={siblings.openNext}>Slide</button>
        </>
      )}
    </>
  );
}

/** A viewer that throws while it renders. */
export function Boom(): never {
  throw new Error("boom");
}
