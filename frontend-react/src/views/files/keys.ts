/** A key press meant for a field, a dialog or a menu, not the page. */
export function isForSomethingElse(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (
    target.isContentEditable ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)
  ) {
    return true;
  }
  return target.closest('[role="dialog"], [role="menu"]') !== null;
}

/** A key press without Ctrl, Alt or Meta, which a shortcut may take. */
export function isPlainKey(event: KeyboardEvent): boolean {
  return !event.ctrlKey && !event.altKey && !event.metaKey;
}
