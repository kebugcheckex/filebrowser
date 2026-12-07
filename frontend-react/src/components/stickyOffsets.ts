import { useLayoutEffect, useState } from "react";

// The header and the files toolbar stick to the top of the page, and what
// sticks under them needs their heights, which change with the breakpoint
// (the header is 56px on phones and 64px wider) and with the user's font size.
// They are measured into these CSS variables on the root element.
const HEADER_HEIGHT = "--fb-header-height";
const TOOLBAR_HEIGHT = "--fb-toolbar-height";

/** Where the files toolbar sticks: under the header. */
export const belowHeader = `var(${HEADER_HEIGHT}, 0px)`;

/** Where the head of a listing sticks: under the header and the toolbar. */
export const belowToolbar = `calc(${belowHeader} + var(${TOOLBAR_HEIGHT}, 0px))`;

/**
 * Keeps a CSS variable on the root element set to the height of an element,
 * while it is mounted. Pass the result as the element's ref.
 */
function useHeightVariable<T extends HTMLElement>(name: string) {
  const [element, setElement] = useState<T | null>(null);

  useLayoutEffect(() => {
    if (element === null) return;
    const style = document.documentElement.style;
    const measure = () =>
      style.setProperty(name, `${element.getBoundingClientRect().height}px`);
    measure();
    const observer =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(measure);
    observer?.observe(element);
    return () => {
      observer?.disconnect();
      style.removeProperty(name);
    };
  }, [element, name]);

  return setElement;
}

export const useHeaderHeight = <T extends HTMLElement>() =>
  useHeightVariable<T>(HEADER_HEIGHT);

export const useToolbarHeight = <T extends HTMLElement>() =>
  useHeightVariable<T>(TOOLBAR_HEIGHT);
