/**
 * The index of the child folder of `req` that `previous` is in, so that going
 * up selects the folder the user came from, as applyPreSelection does in
 * frontend/src/views/Files.vue.
 */
export function previousChild(
  req: Resource,
  previous: Resource | null
): number {
  if (!req.isDir || previous === null) return -1;
  if (!previous.path.startsWith(req.path)) return -1;
  const childName = previous.path.substring(req.path.length).split("/").shift();
  return req.items.findIndex((item) => item.path == req.path + childName);
}
