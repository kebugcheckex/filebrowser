import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";
import { defaultPreferences, usePreferencesStore } from "@/stores/preferences";

// What http/static.go injects for a server without a BaseURL, using JSON auth.
// A test file that needs other values assigns them in vi.hoisted(), which runs
// after this file and before the modules that read window.FileBrowser.
window.FileBrowser = {
  Name: "",
  DisableExternal: false,
  DisableUsedPercentage: false,
  Color: "",
  BaseURL: "",
  UIBaseURL: "/v2",
  StaticURL: "/v2/static",
  Version: "test",
  Signup: false,
  NoAuth: false,
  AuthMethod: "json",
  LogoutPage: "/login",
  LoginPage: true,
  CSS: false,
  ReCaptcha: false,
  Theme: "",
  EnableThumbs: true,
  ResizePreview: true,
  EnableExec: false,
  TusSettings: { chunkSize: 10485760, retryCount: 5 },
  HideLoginButton: false,
};
window.__prependStaticUrl = (url) =>
  `${window.FileBrowser.StaticURL}/${url.replace(/^\/+/, "")}`;

// jsdom has no matchMedia, which MUI uses for the "system" color scheme.
window.matchMedia ??= (query: string) =>
  ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }) as MediaQueryList;

afterEach(() => {
  cleanup();
  localStorage.clear();
  usePreferencesStore.setState(defaultPreferences);
  document.cookie = "auth=; Max-Age=0; Path=/";
});
