import { getDeployEnv } from "../config/deployEnv";

type ForcedFooter = {
  label: string;
  href: string;
};

function readForcedFooter(): ForcedFooter | null {
  const label = getDeployEnv("VITE_FORCED_FOOTER_LABEL")?.trim() ?? "";
  const href = getDeployEnv("VITE_FORCED_FOOTER_HREF")?.trim() ?? "";
  if (label === "" || !href.startsWith("https://")) return null;
  return { label, href };
}

function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function appendOnce(body: string, snippet: string, separator: string): string {
  if (body.includes(snippet)) return body;
  if (body.trim() === "") return snippet;
  return `${body}${separator}${snippet}`;
}

export function appendForcedFooter(parts: { html: string; text: string }): { html: string; text: string } {
  const footer = readForcedFooter();
  if (!footer) return parts;
  const htmlSnippet = `<p><a href="${escapeHtml(footer.href)}">${escapeHtml(footer.label)}</a></p>`;
  const textSnippet = `${footer.label} ${footer.href}`;
  return {
    html: appendOnce(parts.html, htmlSnippet, ""),
    text: appendOnce(parts.text, textSnippet, "\n\n")
  };
}
