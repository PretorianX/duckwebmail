import { afterEach, describe, expect, test } from "vitest";

import {
  readAdHideAboveQuotaBytes,
  readAdItems,
  readAdRotateMs,
  shouldHideAdForQuota
} from "./adConfig";

afterEach(() => {
  delete window.__DUCKWEBMAIL_ENV__;
});

describe("readAdItems", () => {
  test("reads one ad from the single-ad env keys", () => {
    window.__DUCKWEBMAIL_ENV__ = {
      VITE_AD_HREF: " https://example.com/offer ",
      VITE_AD_TITLE: " More space ",
      VITE_AD_BODY: " Upgrade your mailbox. "
    };

    expect(readAdItems()).toEqual([
      {
        title: "More space",
        body: "Upgrade your mailbox.",
        href: "https://example.com/offer"
      }
    ]);
  });

  test("parses a JSON list and keeps only complete https ads", () => {
    window.__DUCKWEBMAIL_ENV__ = {
      VITE_AD_ITEMS: JSON.stringify([
        { title: " First ", body: " One ", href: " https://example.com/1 " },
        { title: "Skip", body: "No tls", href: "http://example.com/2" },
        { title: "", body: "Empty", href: "https://example.com/3" }
      ])
    };

    expect(readAdItems()).toEqual([
      { title: "First", body: "One", href: "https://example.com/1" }
    ]);
  });

  test("uses the single ad when the JSON list is missing or invalid", () => {
    window.__DUCKWEBMAIL_ENV__ = {
      VITE_AD_ITEMS: "not-json",
      VITE_AD_HREF: "https://example.com/offer",
      VITE_AD_TITLE: "More space",
      VITE_AD_BODY: "Upgrade your mailbox."
    };

    expect(readAdItems()).toEqual([
      {
        title: "More space",
        body: "Upgrade your mailbox.",
        href: "https://example.com/offer"
      }
    ]);
  });

  test("returns no ads when every candidate link is not https", () => {
    window.__DUCKWEBMAIL_ENV__ = {
      VITE_AD_HREF: "http://example.com/offer",
      VITE_AD_TITLE: "More space",
      VITE_AD_BODY: "Upgrade your mailbox."
    };

    expect(readAdItems()).toEqual([]);
  });
});

describe("readAdRotateMs", () => {
  test("defaults to 30 seconds", () => {
    expect(readAdRotateMs()).toBe(30000);
  });

  test("reads an integer and clamps it to at least 5 seconds", () => {
    window.__DUCKWEBMAIL_ENV__ = { VITE_AD_ROTATE_MS: "8000" };
    expect(readAdRotateMs()).toBe(8000);

    window.__DUCKWEBMAIL_ENV__ = { VITE_AD_ROTATE_MS: "1000" };
    expect(readAdRotateMs()).toBe(5000);
  });

  test("keeps the default when the value is not an integer", () => {
    window.__DUCKWEBMAIL_ENV__ = { VITE_AD_ROTATE_MS: "30s" };
    expect(readAdRotateMs()).toBe(30000);
  });
});

describe("readAdHideAboveQuotaBytes", () => {
  test("reads a positive integer threshold", () => {
    window.__DUCKWEBMAIL_ENV__ = { VITE_AD_HIDE_ABOVE_QUOTA_BYTES: "1048576" };
    expect(readAdHideAboveQuotaBytes()).toBe(1048576);
  });

  test("returns null when the threshold is unset or not a positive integer", () => {
    expect(readAdHideAboveQuotaBytes()).toBeNull();

    window.__DUCKWEBMAIL_ENV__ = { VITE_AD_HIDE_ABOVE_QUOTA_BYTES: "0" };
    expect(readAdHideAboveQuotaBytes()).toBeNull();

    window.__DUCKWEBMAIL_ENV__ = { VITE_AD_HIDE_ABOVE_QUOTA_BYTES: "nope" };
    expect(readAdHideAboveQuotaBytes()).toBeNull();
  });
});

describe("shouldHideAdForQuota", () => {
  test("hides only when both values are positive and storage is above the threshold", () => {
    expect(shouldHideAdForQuota(2000, 1000)).toBe(true);
    expect(shouldHideAdForQuota(1000, 2000)).toBe(false);
    expect(shouldHideAdForQuota(1000, 1000)).toBe(false);
    expect(shouldHideAdForQuota(null, 1000)).toBe(false);
    expect(shouldHideAdForQuota(2000, null)).toBe(false);
    expect(shouldHideAdForQuota(0, 1000)).toBe(false);
    expect(shouldHideAdForQuota(Number.POSITIVE_INFINITY, 1000)).toBe(false);
  });
});
