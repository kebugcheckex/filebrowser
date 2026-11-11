import i18next from "i18next";
import { initReactI18next } from "react-i18next";
// The one translation source shared with the Vue UI. Add new strings to this
// file; the other locales in that directory are overwritten by Transifex.
import en from "../../../frontend/src/i18n/en.json";

void i18next.use(initReactI18next).init({
  lng: "en",
  fallbackLng: "en",
  resources: { en: { translation: en } },
  // The catalogs use vue-i18n's single-brace placeholders ({count}).
  interpolation: { prefix: "{", suffix: "}", escapeValue: false },
  // Keys never contain a namespace, and some values contain ":".
  nsSeparator: false,
  returnNull: false,
  initAsync: false,
});

export default i18next;
