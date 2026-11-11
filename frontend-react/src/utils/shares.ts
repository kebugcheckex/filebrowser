import dayjs from "@/utils/dayjs";

/**
 * Permanent shares first, then the ones that expire soonest, like sort in
 * components/prompts/Share.vue. `expire` is a Unix time in seconds, 0 for a
 * permanent share.
 */
export function sortShares(links: Share[]): Share[] {
  return [...links].sort((a, b) => {
    if (a.expire === 0) return -1;
    if (b.expire === 0) return 1;
    return Number(a.expire) - Number(b.expire);
  });
}

/** When a share expires, relative to now, or `permanent`. */
export function shareExpiry(link: Share, permanent: string): string {
  return link.expire !== 0
    ? dayjs(Number(link.expire) * 1000).fromNow()
    : permanent;
}
