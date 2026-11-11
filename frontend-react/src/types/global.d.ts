export {};

declare global {
  /** Values the Go server injects into public/index.html (http/static.go). */
  interface FileBrowserGlobals {
    Name: string;
    DisableExternal: boolean;
    DisableUsedPercentage: boolean;
    Color: string;
    /** Where the server lives. API, raw, TUS and websocket URLs start here. */
    BaseURL: string;
    /** Router base of this UI: BaseURL plus the UI prefix (/v2). */
    UIBaseURL: string;
    StaticURL: string;
    Version: string;
    Signup: boolean;
    NoAuth: boolean;
    AuthMethod: string;
    LogoutPage: string;
    LoginPage: boolean;
    CSS: boolean;
    ReCaptcha: boolean;
    ReCaptchaHost?: string;
    ReCaptchaKey?: string;
    Theme: "" | "light" | "dark";
    EnableThumbs: boolean;
    ResizePreview: boolean;
    EnableExec: boolean;
    TusSettings: { chunkSize: number; retryCount: number };
    HideLoginButton: boolean;
  }

  interface Window {
    FileBrowser: FileBrowserGlobals;
    __prependStaticUrl: (url: string) => string;
  }
}
