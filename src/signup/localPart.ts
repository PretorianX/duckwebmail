import { RESERVED_LOCAL_PART_NAMES } from "./reservedNames";

export const LOCAL_PART_PATTERN = /^[a-z0-9][a-z0-9._-]{2,31}$/;

export const PUBLIC_MAILBOX_DOMAINS = ["aelo.email", "aelomail.com"] as const;
export type PublicMailboxDomain = (typeof PUBLIC_MAILBOX_DOMAINS)[number];

const RESERVED = new Set(RESERVED_LOCAL_PART_NAMES.map(collapseLocalPart));

export function collapseLocalPart(value: string): string {
  return value.toLowerCase().replace(/[._-]/g, "");
}

function matchesReserved(collapsed: string): boolean {
  if (RESERVED.has(collapsed)) return true;
  for (const name of RESERVED) {
    if (!collapsed.startsWith(name)) continue;
    const rest = collapsed.slice(name.length);
    if (/^[0-9]+$/.test(rest)) return true;
  }
  return false;
}

/** True for RFC role mailboxes, business role names, and evasions of those names. */
export function isReservedLocalPart(value: string): boolean {
  const base = value.trim().toLowerCase().split("+", 1)[0] ?? "";
  if (matchesReserved(collapseLocalPart(base))) return true;
  for (const token of base.split(/[._-]+/)) {
    if (token && matchesReserved(collapseLocalPart(token))) return true;
  }
  return false;
}

export function isPublicMailboxDomain(value: string): value is PublicMailboxDomain {
  return (PUBLIC_MAILBOX_DOMAINS as readonly string[]).includes(value);
}

export function localPartProblem(value: string): "format" | "reserved" | null {
  const normalized = value.trim().toLowerCase();
  if (isReservedLocalPart(normalized)) return "reserved";
  if (!LOCAL_PART_PATTERN.test(normalized)) return "format";
  if (/[._-]{2,}/.test(normalized) || /[._-]$/.test(normalized)) return "format";
  return null;
}

export function passwordProblem(password: string, localPart: string, domain: string): "password" | null {
  const email = `${localPart.trim().toLowerCase()}@${domain.trim().toLowerCase()}`;
  const lowered = password.toLowerCase();
  if (password.length < 10 || password.length > 128) return "password";
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) return "password";
  if (lowered === email || lowered === localPart.trim().toLowerCase()) return "password";
  return null;
}
