export type DeployEnvKey =
  | "VITE_DEFAULT_THEME"
  | "VITE_DEFAULT_SCHEME"
  | "VITE_LOGIN_BRANDING"
  | "VITE_LOGIN_TAGLINE"
  | "VITE_LOGIN_EMAIL_PLACEHOLDER"
  | "VITE_COPYRIGHT_HOLDER"
  | "VITE_BRAND_MARK"
  | "VITE_BRAND_LOGO_URL"
  | "VITE_FAVICON_URL"
  | "VITE_DOCUMENT_TITLE"
  | "VITE_AD_HREF"
  | "VITE_AD_TITLE"
  | "VITE_AD_BODY"
  | "VITE_AD_ITEMS"
  | "VITE_AD_ROTATE_MS"
  | "VITE_AD_HIDE_ABOVE_QUOTA_BYTES"
  | "VITE_AUTH_HANDOFF_URL"
  | "VITE_FORCED_FOOTER_LABEL"
  | "VITE_FORCED_FOOTER_HREF";

export type DeployEnv = Partial<Record<DeployEnvKey, string>>;

function fromWindow(): DeployEnv {
  const win = window as unknown as { __DUCKWEBMAIL_ENV__?: DeployEnv };
  return win.__DUCKWEBMAIL_ENV__ ?? {};
}

function fromImportMeta(): DeployEnv {
  // Vite injects these at build-time. In production we prefer runtime injection.
  const env = (import.meta as unknown as { env?: Record<string, unknown> }).env;
  return {
    VITE_DEFAULT_THEME: env?.VITE_DEFAULT_THEME as string | undefined,
    VITE_DEFAULT_SCHEME: env?.VITE_DEFAULT_SCHEME as string | undefined,
    VITE_LOGIN_BRANDING: env?.VITE_LOGIN_BRANDING as string | undefined,
    VITE_LOGIN_TAGLINE: env?.VITE_LOGIN_TAGLINE as string | undefined,
    VITE_LOGIN_EMAIL_PLACEHOLDER: env?.VITE_LOGIN_EMAIL_PLACEHOLDER as string | undefined,
    VITE_COPYRIGHT_HOLDER: env?.VITE_COPYRIGHT_HOLDER as string | undefined,
    VITE_BRAND_MARK: env?.VITE_BRAND_MARK as string | undefined,
    VITE_BRAND_LOGO_URL: env?.VITE_BRAND_LOGO_URL as string | undefined,
    VITE_FAVICON_URL: env?.VITE_FAVICON_URL as string | undefined,
    VITE_DOCUMENT_TITLE: env?.VITE_DOCUMENT_TITLE as string | undefined,
    VITE_AD_HREF: env?.VITE_AD_HREF as string | undefined,
    VITE_AD_TITLE: env?.VITE_AD_TITLE as string | undefined,
    VITE_AD_BODY: env?.VITE_AD_BODY as string | undefined,
    VITE_AD_ITEMS: env?.VITE_AD_ITEMS as string | undefined,
    VITE_AD_ROTATE_MS: env?.VITE_AD_ROTATE_MS as string | undefined,
    VITE_AD_HIDE_ABOVE_QUOTA_BYTES: env?.VITE_AD_HIDE_ABOVE_QUOTA_BYTES as string | undefined,
    VITE_AUTH_HANDOFF_URL: env?.VITE_AUTH_HANDOFF_URL as string | undefined,
    VITE_FORCED_FOOTER_LABEL: env?.VITE_FORCED_FOOTER_LABEL as string | undefined,
    VITE_FORCED_FOOTER_HREF: env?.VITE_FORCED_FOOTER_HREF as string | undefined
  };
}

export function getDeployEnv(key: DeployEnvKey): string | undefined {
  const win = fromWindow()[key];
  if (typeof win === "string") return win;

  const built = fromImportMeta()[key];
  if (typeof built === "string") return built;

  return undefined;
}

/** Default glyph when no logo URL and env mark is unset. */
export const DEFAULT_BRAND_MARK = "🦆";

export function getBrandMark(): string {
  const raw = getDeployEnv("VITE_BRAND_MARK");
  if (raw === undefined) return DEFAULT_BRAND_MARK;
  return raw;
}

export function getBrandLogoUrl(): string | undefined {
  const url = getDeployEnv("VITE_BRAND_LOGO_URL")?.trim();
  return url ? url : undefined;
}

export function getCopyrightHolder(): string {
  return getDeployEnv("VITE_COPYRIGHT_HOLDER")?.trim() || "mail-duck.com";
}

export function getDocumentTitleFallback(brandingName: string): string {
  const title = getDeployEnv("VITE_DOCUMENT_TITLE")?.trim();
  if (title) return title;
  const branding = getDeployEnv("VITE_LOGIN_BRANDING")?.trim();
  if (branding) return branding;
  return brandingName;
}
