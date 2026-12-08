import { isAeloMailHost } from "../brand/aeloHost";

export const PLUS_PRICING_URL = "https://aelomail.com/#pricing";

export const PLUS_AD_ROTATE_MS = 8000;

export const PLUS_ADS = [
  { id: "adFree", titleKey: "ads.plus.adFree.title", bodyKey: "ads.plus.adFree.body" },
  { id: "storage", titleKey: "ads.plus.storage.title", bodyKey: "ads.plus.storage.body" },
  { id: "apps", titleKey: "ads.plus.apps.title", bodyKey: "ads.plus.apps.body" },
  { id: "addresses", titleKey: "ads.plus.addresses.title", bodyKey: "ads.plus.addresses.body" },
  { id: "price", titleKey: "ads.plus.price.title", bodyKey: "ads.plus.price.body" }
] as const;

export function nextPlusAdIndex(index: number, count = PLUS_ADS.length): number {
  if (count <= 0) return 0;
  return (index + 1) % count;
}

export function showsPlusHouseAd(hostname: string): boolean {
  return isAeloMailHost(hostname);
}
