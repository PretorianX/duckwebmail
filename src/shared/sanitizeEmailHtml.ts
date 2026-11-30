import DOMPurify from "dompurify";

let hooksInstalled = false;

export type SanitizeEmailHtmlOptions = {
  /** When false (default), strip http(s) image URLs to prevent tracking pixels. */
  allowRemoteImages?: boolean;
};

function stripAsciiControls(value: string): string {
  let out = "";
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 31 || code === 127) continue;
    out += value[i] ?? "";
  }
  return out;
}

function installHooksOnce() {
  if (hooksInstalled) return;
  hooksInstalled = true;

  DOMPurify.addHook("afterSanitizeAttributes", (node) => {
    if (!(node instanceof Element)) return;

    const attrs = ["href", "src", "xlink:href"] as const;
    for (const attr of attrs) {
      if (!node.hasAttribute(attr)) continue;
      const raw = node.getAttribute(attr);
      if (!raw) continue;

      const normalized2 = stripAsciiControls(raw.trim())
        .replace(/\s+/g, "")
        .toLowerCase();

      if (normalized2.startsWith("javascript:") || normalized2.startsWith("vbscript:")) {
        node.removeAttribute(attr);
      }
    }
  });
}

function stripRemoteImageSources(html: string): string {
  const doc = new DOMParser().parseFromString(html || "", "text/html");
  for (const img of Array.from(doc.querySelectorAll("img"))) {
    const src = (img.getAttribute("src") ?? "").trim();
    // Match http(s):, protocol-relative (//) URLs
    if (/^(https?:)?\/\//i.test(src)) {
      img.removeAttribute("src");
      img.setAttribute("data-remote-src", src);
      img.setAttribute("alt", img.getAttribute("alt") || "Image blocked");
    }
    
    // Strip srcset which can also contain remote URLs
    const srcset = (img.getAttribute("srcset") ?? "").trim();
    if (srcset && /^(https?:)?\/\//i.test(srcset)) {
      img.removeAttribute("srcset");
      img.setAttribute("data-remote-srcset", srcset);
    }
  }
  return doc.body.innerHTML;
}

export function sanitizeEmailHtml(
  htmlContent: string,
  options: SanitizeEmailHtmlOptions = {}
): string {
  if (!htmlContent || htmlContent.trim().length === 0) return "";
  installHooksOnce();

  const allowRemoteImages = options.allowRemoteImages === true;

  let sanitized =
    DOMPurify.sanitize(htmlContent, {
      ADD_TAGS: ["style"],
      ADD_ATTR: ["target", "data-remote-src"],
      FORBID_TAGS: ["script", "iframe", "object", "embed", "form", "input", "button", "textarea", "select"],
      FORBID_ATTR: ["onerror", "onload", "onclick", "onmouseover"],
      ALLOW_DATA_ATTR: false,
      ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|tel|blob|data|cid):|[^a-z]|[a-z+.-]+(?:[^a-z+.-:]|$))/i
    }) ?? "";

  if (!allowRemoteImages) {
    sanitized = stripRemoteImageSources(sanitized);
  }

  return sanitized;
}
