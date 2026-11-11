import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Outlet, useMatches } from "react-router";
import type { RouteHandle } from "@/router";
import { name } from "@/utils/constants";

/** Sets the document title from the deepest route with a title handle. */
export default function Root() {
  const { t, i18n } = useTranslation();
  const matches = useMatches();
  const title = matches
    .map((match) => (match.handle as RouteHandle | undefined)?.title)
    .filter((key) => key !== undefined)
    .at(-1);

  useEffect(() => {
    document.title = title ? `${t(title)} - ${name}` : name;
  }, [t, title]);

  useEffect(() => {
    document.documentElement.lang = i18n.language;
  }, [i18n.language]);

  return <Outlet />;
}
