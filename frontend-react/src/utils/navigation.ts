// utils/auth.ts has to navigate on logout, like the Vue version does with
// router.push, but the router imports the views that import utils/auth.ts.
// createAppRouter registers its navigate function here to break that cycle.
type Navigate = (to: string) => unknown;

let navigateImpl: Navigate | null = null;

export function setNavigate(navigate: Navigate | null) {
  navigateImpl = navigate;
}

export function navigate(to: string) {
  if (navigateImpl === null) {
    throw new Error("navigate called before the router was created");
  }
  void navigateImpl(to);
}
