import { parseEmailList } from "./compose";

const EMAIL =
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

export const INVALID_RECIPIENT_MESSAGE = "Invalid recipient address. Check the To, Cc, and Bcc fields.";

export function findInvalidRecipient(input: string): string | null {
  for (const email of parseEmailList(input)) {
    if (!EMAIL.test(email)) return email;
  }
  return null;
}

export function friendlySendError(raw: string): string {
  const lower = raw.toLowerCase();
  if (
    lower.includes("invalid e-mail address") ||
    lower.includes("invalid email address") ||
    lower.includes("invalid recipient")
  ) {
    return INVALID_RECIPIENT_MESSAGE;
  }
  if (lower.includes("stalwart") || lower.includes("admin ui")) {
    return "Couldn't send this message. Check the addresses and try again.";
  }
  return raw;
}

export function draftCreatedOnlyForThisSend(priorDraftId: string | null): boolean {
  return priorDraftId == null || priorDraftId.trim() === "";
}

export function sendWasRejected(raw: string): boolean {
  const lower = raw.toLowerCase();
  return lower.includes("invalidproperties") || lower.includes("invalid e-mail") || lower.includes("invalid email");
}
