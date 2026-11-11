import { describe, expect, it } from "vitest";
import i18n from "@/i18n";

describe("i18n", () => {
  it("reads the shared English catalog", () => {
    expect(i18n.t("login.submit")).toBe("Login");
  });

  it("interpolates the catalogs' single-brace placeholders", () => {
    expect(i18n.t("login.passwordTooShort", { min: 8 })).toBe(
      "Password must be at least 8 characters"
    );
    expect(i18n.t("sidebar.diskUsed", { used: "1 GB", total: "2 GB" })).toBe(
      "1 GB of 2 GB used"
    );
  });

  it("does not HTML-escape values; React escapes them when rendering", () => {
    expect(i18n.t("login.passwordTooShort", { min: "<b>" })).toBe(
      "Password must be at least <b> characters"
    );
  });
});
