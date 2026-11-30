import { afterEach, describe, expect, test, vi } from "vitest";

vi.mock("../config/deployEnv", () => ({
  getDeployEnv: vi.fn((key: string) => {
    if (key === "VITE_DOCUMENT_TITLE") return "Pure Email";
    if (key === "VITE_FAVICON_URL") return "https://cdn.test/favicon.ico";
    return undefined;
  }),
  getDocumentTitleFallback: vi.fn(() => "Pure Email")
}));

import { applyBrandChrome } from "./applyBrandChrome";

describe("applyBrandChrome", () => {
  afterEach(() => {
    document.title = "";
    document.querySelectorAll("link[rel='icon']").forEach((el) => el.remove());
  });

  test("sets document title and favicon link", () => {
    applyBrandChrome();
    expect(document.title).toBe("Pure Email");
    const link = document.querySelector<HTMLLinkElement>("link[rel='icon']");
    expect(link?.href).toBe("https://cdn.test/favicon.ico");
  });
});
