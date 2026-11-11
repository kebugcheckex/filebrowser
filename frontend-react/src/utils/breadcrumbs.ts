/**
 * The trail for a location under `base`, built like the Vue Breadcrumbs
 * component: each URL extends the previous one with the still encoded
 * segment, and only the label is decoded. Past three levels the oldest are
 * dropped and the first remaining one reads "...".
 */
export function breadcrumbItems(pathname: string, base: string): BreadCrumb[] {
  const relativePath = pathname.replace(base, "");
  const parts = relativePath.split("/");

  if (parts[0] === "") {
    parts.shift();
  }

  if (parts[parts.length - 1] === "") {
    parts.pop();
  }

  const breadcrumbs: BreadCrumb[] = [];
  let url = base + "/";
  for (const part of parts) {
    url += part + "/";
    breadcrumbs.push({ name: safeDecode(part), url });
  }

  if (breadcrumbs.length > 3) {
    breadcrumbs.splice(0, breadcrumbs.length - 4);
    breadcrumbs[0].name = "...";
  }

  return breadcrumbs;
}

// A segment with a stray "%" cannot be decoded. Show it as it is.
function safeDecode(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}
