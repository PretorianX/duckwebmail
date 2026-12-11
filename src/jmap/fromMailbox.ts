export type FromAddress = { name?: string; email: string };

const ATEXT = /^[A-Za-z0-9!#$%&'*+\-/=?^_`{|}~]$/;

/** Join the two person names. A blank name is left out. */
export function joinPersonName(givenName?: string | null, familyName?: string | null): string {
  return [givenName ?? "", familyName ?? ""]
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .join(" ");
}

function needsQuotedString(displayName: string): boolean {
  for (const char of displayName) {
    const code = char.codePointAt(0) ?? 0;
    if (code > 127) return false;
  }
  for (const char of displayName) {
    if (char === " ") continue;
    if (!ATEXT.test(char)) return true;
  }
  return false;
}

/** RFC 5322 display-name. Quote the whole name when it contains a special. */
export function quoteDisplayName(displayName: string): string {
  if (!needsQuotedString(displayName)) return displayName;
  const escaped = displayName.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  return `"${escaped}"`;
}

/**
 * RFC 5322 mailbox. The JMAP name stays decoded: the server quotes it on the header.
 */
export function formatFromMailbox(email: string, givenName?: string | null, familyName?: string | null): string {
  const addr = email.trim();
  const displayName = joinPersonName(givenName, familyName);
  if (displayName === "") return addr;
  return `${quoteDisplayName(displayName)} <${addr}>`;
}

export function buildFromAddress(email: string, givenName?: string | null, familyName?: string | null): FromAddress {
  const addr = email.trim();
  const displayName = joinPersonName(givenName, familyName);
  if (displayName === "") return { email: addr };
  return { name: displayName, email: addr };
}
