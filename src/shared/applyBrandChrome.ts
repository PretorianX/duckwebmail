import { getDeployEnv, getDocumentTitleFallback } from "../config/deployEnv";

/**
 * Apply deploy-time document title and optional favicon before React mounts.
 */
export function applyBrandChrome(defaultBrandingName = "DuckWebmail"): void {
  document.title = getDocumentTitleFallback(defaultBrandingName);

  const faviconUrl = getDeployEnv("VITE_FAVICON_URL")?.trim();
  if (!faviconUrl) return;

  let link = document.querySelector<HTMLLinkElement>("link[rel='icon']");
  if (!link) {
    link = document.createElement("link");
    link.rel = "icon";
    document.head.appendChild(link);
  }
  link.href = faviconUrl;
}
