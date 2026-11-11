import { useLayoutEffect, useState } from "react";

/**
 * A height that takes an element from where it starts down to the bottom of
 * the viewport, so a viewer can fit its content to the space left under the
 * header and the toolbar. It is measured again when the window resizes.
 * Pass `target` as the element's ref.
 */
export function useFillHeight<T extends HTMLElement>(min = "20rem") {
  const [element, setElement] = useState<T | null>(null);
  const [top, setTop] = useState(0);

  useLayoutEffect(() => {
    if (element === null) return;
    const measure = () =>
      setTop(element.getBoundingClientRect().top + window.scrollY);
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [element]);

  return { target: setElement, height: `max(${min}, calc(100dvh - ${top}px))` };
}
