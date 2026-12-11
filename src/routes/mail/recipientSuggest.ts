import type { ContactRef } from "@pretorianx/mailduck-design-system";

import { parseEmailList } from "../../jmap/compose";

export type RecipientMatch = {
  contactId: string;
  displayName: string;
  email: string;
};

function lastSeparatorIndex(value: string): number {
  let splitAt = -1;
  let inAngles = false;
  for (let index = 0; index < value.length; index += 1) {
    const char = value[index];
    if (char === "<") inAngles = true;
    else if (char === ">") inAngles = false;
    else if ((char === "," || char === ";") && !inAngles) splitAt = index;
  }
  return splitAt;
}

export function activeRecipientQuery(value: string): string {
  const splitAt = lastSeparatorIndex(value);
  const active = splitAt === -1 ? value : value.slice(splitAt + 1);
  return active.trim();
}

function contactEmails(contact: ContactRef): string[] {
  return (contact.emails ?? []).map((entry) => entry.value.trim()).filter((email) => email.length > 0);
}

export function suggestRecipients(contacts: ContactRef[], fieldValue: string): RecipientMatch[] {
  const query = activeRecipientQuery(fieldValue).toLowerCase();
  if (query.length < 1) return [];

  const taken = new Set(parseEmailList(fieldValue).map((token) => token.toLowerCase()));
  const matches: RecipientMatch[] = [];
  for (const contact of contacts) {
    const nameHit = contact.displayName.toLowerCase().includes(query);
    for (const email of contactEmails(contact)) {
      const lower = email.toLowerCase();
      if (taken.has(lower)) continue;
      if (nameHit || lower.includes(query)) {
        matches.push({ contactId: contact.id, displayName: contact.displayName, email });
      }
    }
  }
  return matches;
}

export function addressBookChoices(contacts: ContactRef[], fieldValue: string): RecipientMatch[] {
  const taken = new Set(
    parseEmailList(fieldValue)
      .map((token) => token.toLowerCase())
      .filter((token) => token.includes("@"))
  );
  const choices: RecipientMatch[] = [];
  for (const contact of contacts) {
    for (const email of contactEmails(contact)) {
      if (taken.has(email.toLowerCase())) continue;
      choices.push({ contactId: contact.id, displayName: contact.displayName, email });
    }
  }
  return choices;
}

export function replaceActiveRecipient(value: string, email: string): string {
  const splitAt = lastSeparatorIndex(value);
  const committed = splitAt === -1 ? "" : value.slice(0, splitAt);
  const kept = parseEmailList(committed);
  if (kept.some((token) => token.toLowerCase() === email.toLowerCase())) {
    return kept.join(", ");
  }
  return [...kept, email].join(", ");
}

export function appendRecipient(value: string, email: string): string {
  const active = activeRecipientQuery(value).toLowerCase();
  const tokens = parseEmailList(value);
  const kept = tokens.filter((token, index) => {
    const lower = token.toLowerCase();
    const isTrailingPartial = index === tokens.length - 1 && lower === active && !lower.includes("@");
    return !isTrailingPartial;
  });
  if (kept.some((token) => token.toLowerCase() === email.toLowerCase())) {
    return kept.join(", ");
  }
  return [...kept, email].join(", ");
}
