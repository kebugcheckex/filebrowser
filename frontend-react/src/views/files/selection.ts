/**
 * The selection after a click on the item at `index`, like ListingItem.vue:
 * Ctrl or Cmd (`toggle`) adds and removes it, Shift (`range`) selects the
 * range from the first selected item in `order`, the indexes in the order
 * shown, and a plain click selects only it.
 */
export function clickSelection(
  selected: number[],
  order: number[],
  index: number,
  { toggle, range }: { toggle: boolean; range: boolean }
): number[] {
  if (range && selected.length > 0) {
    const anchor = selected[0];
    const from = order.indexOf(anchor);
    const to = order.indexOf(index);
    const span = order
      .slice(Math.min(from, to), Math.max(from, to) + 1)
      .filter((i) => i !== anchor);
    return [anchor, ...span];
  }
  if (toggle) {
    return selected.includes(index)
      ? selected.filter((i) => i !== index)
      : [...selected, index];
  }
  return [index];
}
