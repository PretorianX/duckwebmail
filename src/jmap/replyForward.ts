import { escapeHtml, plainTextToHtml } from "../routes/mail/utils";

export type ReplyForwardSource = {
  from: string;
  to: string;
  subject: string;
  text?: string;
  html?: string;
  messageId?: string | string[] | null;
  references?: string | string[] | null;
  receivedAt: string;
};

export type ReplyForwardDraft = {
  to: string;
  subject: string;
  body: string;
  inReplyTo: string[];
  references: string[];
};

function asIdList(value: string | string[] | null | undefined): string[] {
  if (!value) return [];
  if (Array.isArray(value)) return value.map((v) => v.trim()).filter(Boolean);
  const trimmed = value.trim();
  return trimmed ? [trimmed] : [];
}

function ensurePrefix(subject: string, prefix: "Re:" | "Fwd:"): string {
  const trimmed = subject.trim() || "(no subject)";
  const re = new RegExp(`^${prefix}\\s*`, "i");
  if (re.test(trimmed)) return trimmed;
  return `${prefix} ${trimmed}`;
}

function extractReplyAddress(from: string): string {
  const m = from.match(/<([^>]+)>/);
  return (m?.[1] ?? from).trim();
}

function quotePlainAsHtml(text: string): string {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const quoted = lines.map((line) => `> ${line}`).join("\n");
  return plainTextToHtml(quoted);
}

function buildQuotedBlock(params: {
  from: string;
  receivedAt: string;
  text?: string;
  html?: string;
}): string {
  const when = new Date(params.receivedAt);
  const whenLabel = Number.isNaN(when.getTime()) ? params.receivedAt : when.toUTCString();
  const intro = `<p>${escapeHtml(`On ${whenLabel}, ${params.from} wrote:`)}</p>`;

  if (params.html && params.html.trim()) {
    return `${intro}<blockquote>${params.html}</blockquote>`;
  }
  if (params.text && params.text.trim()) {
    return `${intro}${quotePlainAsHtml(params.text)}`;
  }
  return intro;
}

export function buildReplyDraft(source: ReplyForwardSource): ReplyForwardDraft {
  const messageIds = asIdList(source.messageId);
  const priorRefs = asIdList(source.references);
  const references = [...priorRefs];
  for (const id of messageIds) {
    if (!references.includes(id)) references.push(id);
  }

  return {
    to: extractReplyAddress(source.from),
    subject: ensurePrefix(source.subject, "Re:"),
    body: buildQuotedBlock(source),
    inReplyTo: messageIds,
    references
  };
}

export function buildForwardDraft(source: ReplyForwardSource): ReplyForwardDraft {
  const header = [
    "---------- Forwarded message ---------",
    `From: ${source.from}`,
    `Date: ${source.receivedAt}`,
    `Subject: ${source.subject}`,
    `To: ${source.to}`
  ].join("\n");

  const content =
    source.html && source.html.trim()
      ? `<pre>${escapeHtml(header)}</pre>${source.html}`
      : plainTextToHtml(`${header}\n\n${source.text ?? ""}`);

  return {
    to: "",
    subject: ensurePrefix(source.subject, "Fwd:"),
    body: content,
    inReplyTo: [],
    references: []
  };
}
