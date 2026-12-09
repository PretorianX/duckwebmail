import { getDeployEnv } from "../config/deployEnv";

export type AdCopy = {
  title: string;
  body: string;
  href: string;
};

const DEFAULT_ROTATE_MS = 30000;
const MIN_ROTATE_MS = 5000;

function readInteger(raw: string | undefined): number | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const value = Number(trimmed);
  if (!Number.isInteger(value)) return null;
  return value;
}

function readAdCopy(value: unknown): AdCopy | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  if (typeof record.title !== "string" || typeof record.body !== "string" || typeof record.href !== "string") {
    return null;
  }
  const title = record.title.trim();
  const body = record.body.trim();
  const href = record.href.trim();
  if (!title || !body || !href.startsWith("https://")) return null;
  return { title, body, href };
}

function readSingleAd(): AdCopy | null {
  return readAdCopy({
    title: getDeployEnv("VITE_AD_TITLE"),
    body: getDeployEnv("VITE_AD_BODY"),
    href: getDeployEnv("VITE_AD_HREF")
  });
}

export function readAdItems(): AdCopy[] {
  const raw = getDeployEnv("VITE_AD_ITEMS")?.trim();
  if (raw) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const items = parsed.flatMap((item) => {
          const ad = readAdCopy(item);
          return ad ? [ad] : [];
        });
        if (items.length > 0) return items;
      }
    } catch {
      // Invalid JSON uses the single-ad keys below.
    }
  }

  const single = readSingleAd();
  return single ? [single] : [];
}

export function readAdRotateMs(): number {
  const parsed = readInteger(getDeployEnv("VITE_AD_ROTATE_MS"));
  if (parsed === null) return DEFAULT_ROTATE_MS;
  return Math.max(MIN_ROTATE_MS, parsed);
}

export function readAdHideAboveQuotaBytes(): number | null {
  const parsed = readInteger(getDeployEnv("VITE_AD_HIDE_ABOVE_QUOTA_BYTES"));
  if (parsed === null || parsed <= 0) return null;
  return parsed;
}

export function shouldHideAdForQuota(
  storageLimitBytes: number | null | undefined,
  thresholdBytes: number | null
): boolean {
  const storageOk = typeof storageLimitBytes === "number" && Number.isFinite(storageLimitBytes) && storageLimitBytes > 0;
  const thresholdOk = typeof thresholdBytes === "number" && Number.isFinite(thresholdBytes) && thresholdBytes > 0;
  return storageOk && thresholdOk && storageLimitBytes > thresholdBytes;
}
