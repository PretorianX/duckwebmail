import { htmlToPlainText } from "../jmap/htmlToText";
import { sanitizeEmailHtml } from "./sanitizeEmailHtml";

export const SIGNATURE_MAX_BYTES = 4096;
export const SIGNATURE_STORAGE_KEY = "duckwebmail:signatures";

const PLAIN_SIGNATURE_SEPARATOR = "-- ";
const BLOCK_TAG = /^(p|div|ul|ol|blockquote|pre|table|h[1-6])$/i;

export type SignatureRecord = {
  id: string;
  name: string;
  text: string;
  html: string;
};

export type SignatureSettings = {
  defaultId: string | null;
  items: SignatureRecord[];
};

export class SignatureTooLargeError extends Error {
  readonly format: "text" | "html";

  constructor(format: "text" | "html") {
    super(
      format === "text"
        ? "Plain text is larger than 4096 UTF-8 bytes."
        : "HTML is larger than 4096 UTF-8 bytes."
    );
    this.name = "SignatureTooLargeError";
    this.format = format;
  }
}

export function plainSignatureText(text: string): string {
  const body = text.replaceAll("\r\n", "\n").replaceAll("\r", "\n");
  return `${PLAIN_SIGNATURE_SEPARATOR}\n${body}`;
}

function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

function emptySettings(): SignatureSettings {
  return { defaultId: null, items: [] };
}

function isSignatureRecord(value: unknown): value is SignatureRecord {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.id === "string" &&
    row.id !== "" &&
    typeof row.name === "string" &&
    typeof row.text === "string" &&
    typeof row.html === "string"
  );
}

export function readSignatureSettings(): SignatureSettings {
  const raw = localStorage.getItem(SIGNATURE_STORAGE_KEY);
  if (!raw) return emptySettings();
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return emptySettings();
  }
  if (!parsed || typeof parsed !== "object") return emptySettings();
  const body = parsed as { defaultId?: unknown; items?: unknown };
  const items = Array.isArray(body.items) ? body.items.filter(isSignatureRecord) : [];
  const defaultId =
    typeof body.defaultId === "string" && items.some((item) => item.id === body.defaultId) ? body.defaultId : null;
  return { defaultId, items };
}

function writeSignatureSettings(settings: SignatureSettings): void {
  localStorage.setItem(SIGNATURE_STORAGE_KEY, JSON.stringify(settings));
}

function assertSignatureSize(text: string, html: string): void {
  if (utf8ByteLength(text) > SIGNATURE_MAX_BYTES) throw new SignatureTooLargeError("text");
  if (utf8ByteLength(html) > SIGNATURE_MAX_BYTES) throw new SignatureTooLargeError("html");
}

function escapeSignatureText(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function signatureTextToHtml(value: string): string {
  const trimmed = value.trim();
  if (trimmed === "") return "";
  return `<p>${escapeSignatureText(trimmed).replaceAll("\n", "<br />")}</p>`;
}

function completedSignatureParts(text: string, html: string): { text: string; html: string } {
  const textBlank = text.trim() === "";
  const htmlBlank = html.trim() === "";
  if (!textBlank && htmlBlank) return { text, html: signatureTextToHtml(text) };
  if (textBlank && !htmlBlank) return { text: htmlToPlainText(html), html };
  return { text, html };
}

export function addSignature(input: { name: string; text: string; html: string }): SignatureRecord {
  const name = input.name.trim();
  if (name === "") throw new Error("Signature name is required.");
  assertSignatureSize(input.text, input.html);
  const providedHtml = sanitizeEmailHtml(input.html);
  const filled = completedSignatureParts(input.text, providedHtml);
  const html = filled.html === providedHtml ? providedHtml : sanitizeEmailHtml(filled.html);
  assertSignatureSize(filled.text, html);
  const current = readSignatureSettings();
  const record: SignatureRecord = {
    id: window.crypto.randomUUID(),
    name,
    text: filled.text,
    html
  };
  writeSignatureSettings({
    defaultId: current.defaultId ?? record.id,
    items: [...current.items, record]
  });
  return record;
}

export function setDefaultSignature(id: string): void {
  const current = readSignatureSettings();
  if (!current.items.some((item) => item.id === id)) throw new Error("Signature was not found.");
  writeSignatureSettings({ ...current, defaultId: id });
}

export function defaultSignature(): SignatureRecord | null {
  const current = readSignatureSettings();
  if (!current.defaultId) return null;
  return current.items.find((item) => item.id === current.defaultId) ?? null;
}

function signatureInnerHtml(html: string): string {
  const trimmed = html.trim();
  if (trimmed === "") return "<p></p>";
  const doc = new DOMParser().parseFromString(trimmed, "text/html");
  const children = Array.from(doc.body.children);
  if (children.length > 0 && children.every((element) => BLOCK_TAG.test(element.tagName))) {
    return doc.body.innerHTML;
  }
  return `<p>${doc.body.innerHTML}</p>`;
}

export function signatureBlockHtml(
  signature: Pick<SignatureRecord, "id" | "html"> & { text?: string }
): string {
  const html = completedSignatureParts(signature.text ?? "", signature.html).html;
  const doc = document.implementation.createHTMLDocument("");
  const block = doc.createElement("div");
  block.setAttribute("data-signature", signature.id);
  block.innerHTML = signatureInnerHtml(html);
  return block.outerHTML;
}

export function signatureIdFromHtml(html: string): string | null {
  const doc = new DOMParser().parseFromString(html || "", "text/html");
  const id = doc.body.querySelector("[data-signature]")?.getAttribute("data-signature") ?? "";
  return id === "" ? null : id;
}

export function signatureTextForHtml(html: string): string | null {
  const id = signatureIdFromHtml(html);
  if (!id) return null;
  const item = readSignatureSettings().items.find((row) => row.id === id);
  if (!item) return null;
  return completedSignatureParts(item.text, item.html).text;
}

export function swapSignatureBlock(html: string, signature: Pick<SignatureRecord, "id" | "html">): string {
  const doc = new DOMParser().parseFromString(html || "", "text/html");
  const next = new DOMParser().parseFromString(signatureBlockHtml(signature), "text/html").body.firstElementChild;
  if (!next) return html;
  const imported = doc.importNode(next, true);
  const blocks = Array.from(doc.body.querySelectorAll("[data-signature]"));
  const first = blocks[0];
  if (!first) {
    doc.body.appendChild(imported);
    return doc.body.innerHTML;
  }
  first.replaceWith(imported);
  for (const extra of blocks.slice(1)) extra.remove();
  return doc.body.innerHTML;
}

export function composePlainText(html: string, signatureText: string | null): string {
  const doc = new DOMParser().parseFromString(html || "", "text/html");
  const block = doc.body.querySelector("[data-signature]");
  if (!block || signatureText === null) return htmlToPlainText(html);
  const after = doc.createElement("div");
  while (block.nextSibling) after.appendChild(block.nextSibling);
  block.remove();
  const beforeText = htmlToPlainText(doc.body.innerHTML);
  const afterText = htmlToPlainText(after.innerHTML);
  const signature = plainSignatureText(signatureText);
  const parts = [beforeText, signature, afterText].filter((part) => part !== "");
  return parts.join("\n\n");
}

export function htmlWithoutSignatureMarker(html: string): string {
  const doc = new DOMParser().parseFromString(html || "", "text/html");
  const blocks = Array.from(doc.body.querySelectorAll("[data-signature]"));
  if (blocks.length === 0) return html;
  for (const block of blocks) {
    const parent = block.parentNode;
    if (!parent) continue;
    while (block.firstChild) parent.insertBefore(block.firstChild, block);
    block.remove();
  }
  return doc.body.innerHTML;
}
