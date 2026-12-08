import { describe, expect, test } from "vitest";

import {
  PLUS_ADS,
  PLUS_AD_ROTATE_MS,
  PLUS_PRICING_URL,
  nextPlusAdIndex,
  showsPlusHouseAd
} from "./plusAds";

describe("Plus house ads", () => {
  test("lists 3 to 5 Plus creatives that all open the pricing page", () => {
    expect(PLUS_ADS.length).toBeGreaterThanOrEqual(3);
    expect(PLUS_ADS.length).toBeLessThanOrEqual(5);
    expect(new Set(PLUS_ADS.map((ad) => ad.id)).size).toBe(PLUS_ADS.length);
    expect(PLUS_PRICING_URL).toBe("https://aelomail.com/#pricing");
    expect(PLUS_AD_ROTATE_MS).toBe(8000);
    for (const ad of PLUS_ADS) {
      expect(ad.titleKey.startsWith("ads.plus.")).toBe(true);
      expect(ad.bodyKey.startsWith("ads.plus.")).toBe(true);
    }
  });

  test("advances one creative and wraps to the first", () => {
    expect(nextPlusAdIndex(0)).toBe(1);
    expect(nextPlusAdIndex(PLUS_ADS.length - 1)).toBe(0);
  });

  test("shows the house ad on AeloMail hosts and on local dev", () => {
    expect(showsPlusHouseAd("webmail.aelomail.com")).toBe(true);
    expect(showsPlusHouseAd("WEBMAIL.AELOMAIL.COM")).toBe(true);
    expect(showsPlusHouseAd("aelo.email")).toBe(true);
    expect(showsPlusHouseAd("localhost")).toBe(true);
    expect(showsPlusHouseAd("127.0.0.1")).toBe(true);
  });

  test("hides the house ad on other mail hosts", () => {
    expect(showsPlusHouseAd("webmail.mail-duck.com")).toBe(false);
    expect(showsPlusHouseAd("not-aelomail.com")).toBe(false);
    expect(showsPlusHouseAd("aelomail.com.evil.com")).toBe(false);
    expect(showsPlusHouseAd("")).toBe(false);
  });
});
