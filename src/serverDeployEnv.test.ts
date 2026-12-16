import { afterEach, describe, expect, test } from "vitest";

import { buildDeployEnvPayload, injectDeployEnvIntoHtml, isWithinDir } from "../server.mjs";

const KEYS = [
  "VITE_DOCUMENT_TITLE",
  "VITE_LOGIN_BRANDING",
  "VITE_LOGIN_EMAIL_PLACEHOLDER",
  "VITE_AD_HREF",
  "VITE_AD_ITEMS",
  "VITE_AD_HIDE_ABOVE_QUOTA_BYTES",
  "VITE_AUTH_HANDOFF_URL",
  "VITE_FORCED_FOOTER_LABEL",
  "VITE_FORCED_FOOTER_HREF"
] as const;

describe("buildDeployEnvPayload", () => {
  const previous = new Map(KEYS.map((key) => [key, process.env[key]]));

  afterEach(() => {
    for (const key of KEYS) {
      const value = previous.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  test("renders one escaped title before the client boots", () => {
    const page = "<head><title>DuckWebmail</title></head>";
    process.env.VITE_DOCUMENT_TITLE = "  Tea & <Mint> $&  ";
    process.env.VITE_LOGIN_BRANDING = "Example";
    const html = injectDeployEnvIntoHtml(page);
    expect(html).toContain("<title>Tea &amp; &lt;Mint&gt; $&amp;</title>");
    expect(html.match(/<title>/g)).toHaveLength(1);
    expect(html).toContain("/__duckwebmail/env.js");
    process.env.VITE_DOCUMENT_TITLE = " ";
    expect(injectDeployEnvIntoHtml(page)).toContain("<title>Example</title>");
    delete process.env.VITE_LOGIN_BRANDING;
    expect(injectDeployEnvIntoHtml(page)).toContain("<title>DuckWebmail</title>");
  });

  test("copies the login email placeholder into the runtime env", () => {
    process.env.VITE_LOGIN_EMAIL_PLACEHOLDER = "e.g. yourmail@pure-email.com";

    expect(buildDeployEnvPayload().VITE_LOGIN_EMAIL_PLACEHOLDER).toBe("e.g. yourmail@pure-email.com");
  });

  test("copies ad href, ad items, and the quota hide threshold into the runtime env", () => {
    process.env.VITE_AD_HREF = "https://example.com/offer";
    process.env.VITE_AD_ITEMS = "[{\"title\":\"First\",\"body\":\"One\",\"href\":\"https://example.com/1\"}]";
    process.env.VITE_AD_HIDE_ABOVE_QUOTA_BYTES = "1048576";

    const payload = buildDeployEnvPayload();

    expect(payload.VITE_AD_HREF).toBe("https://example.com/offer");
    expect(payload.VITE_AD_ITEMS).toBe(
      "[{\"title\":\"First\",\"body\":\"One\",\"href\":\"https://example.com/1\"}]"
    );
    expect(payload.VITE_AD_HIDE_ABOVE_QUOTA_BYTES).toBe("1048576");
  });

  test("copies VITE_AUTH_HANDOFF_URL into the runtime env", () => {
    process.env.VITE_AUTH_HANDOFF_URL = "/api/auth/handoff";
    expect(buildDeployEnvPayload().VITE_AUTH_HANDOFF_URL).toBe("/api/auth/handoff");
  });

  test("copies the forced footer label and href into the runtime env", () => {
    process.env.VITE_FORCED_FOOTER_LABEL = "Sent from Example";
    process.env.VITE_FORCED_FOOTER_HREF = "https://example.com/mail";

    const payload = buildDeployEnvPayload();

    expect(payload.VITE_FORCED_FOOTER_LABEL).toBe("Sent from Example");
    expect(payload.VITE_FORCED_FOOTER_HREF).toBe("https://example.com/mail");
  });
});

describe("isWithinDir", () => {
  test("allows the directory itself for GET / and rejects parent traversal", () => {
    expect(isWithinDir("/app/dist", "/app/dist")).toBe(true);
    expect(isWithinDir("/app/dist/index.html", "/app/dist")).toBe(true);
    expect(isWithinDir("/app/etc/passwd", "/app/dist")).toBe(false);
  });
});
