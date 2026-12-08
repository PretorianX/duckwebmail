import type { AuthState } from "../auth/AuthContext";
import { isAeloMailHost } from "../brand/aeloHost";
import { appendFreeWebmailFooter, FREE_WEBMAIL_FOOTER_TEXT } from "./freeFooter";
import { findResponse, generateCallId, isErrorResponse, jmapRequest } from "./client";
import { getDraftsMailboxId, getOrCreateIdentity, getSentMailboxId, sendEmailSubmission } from "./compose";
import {
  buildInviteHtml,
  buildInviteIcs,
  inviteBrandName,
  invitePlainText,
  isInviteScheme,
  type InviteEvent,
  type InviteMethod,
  type InviteScheme
} from "./inviteMessage";
import { JMAP_CORE, JMAP_MAIL } from "./mailbox";

function currentScheme(): InviteScheme {
  const fromDom = typeof document === "undefined" ? undefined : document.body?.dataset.scheme;
  if (isInviteScheme(fromDom)) return fromDom;
  return "duck";
}

function subjectFor(event: InviteEvent, method: InviteMethod): string {
  const title = event.title.trim();
  return method === "CANCEL" ? `Cancelled: ${title}` : `Invitation: ${title}`;
}

async function createInviteEmail(params: {
  auth: AuthState;
  draftsMailboxId: string;
  fromName: string;
  event: InviteEvent;
  guest: string;
  method: InviteMethod;
  scheme: InviteScheme;
}): Promise<string> {
  const callId = generateCallId("inv");
  const createId = generateCallId("invmail");
  const rawHtml = buildInviteHtml(params.event, params.scheme, params.method);
  const rawText = invitePlainText(params.event, params.scheme, params.method);
  const addFooter = isAeloMailHost(window.location.hostname);
  const html = addFooter ? appendFreeWebmailFooter(rawHtml) : rawHtml;
  const text = addFooter ? `${rawText}\n\n${FREE_WEBMAIL_FOOTER_TEXT}` : rawText;
  const res = await jmapRequest(params.auth.session.apiUrl, params.auth.authHeader, [JMAP_CORE, JMAP_MAIL], [
    [
      "Email/set",
      {
        accountId: params.auth.accountId,
        create: {
          [createId]: {
            mailboxIds: { [params.draftsMailboxId]: true },
            from: [{ name: params.fromName, email: params.event.organizerEmail }],
            to: [{ email: params.guest }],
            subject: subjectFor(params.event, params.method),
            bodyStructure: {
              type: "multipart/alternative",
              subParts: [
                { partId: "1", type: "text/plain" },
                { partId: "2", type: "text/html" },
                { partId: "3", type: "text/calendar", name: "invite.ics" }
              ]
            },
            bodyValues: {
              "1": { value: text },
              "2": { value: html },
              "3": { value: buildInviteIcs(params.event, params.method) }
            }
          }
        }
      },
      callId
    ]
  ]);

  const err = res.methodResponses.find((item) => isErrorResponse(item));
  if (err) throw new Error("Invite email failed");
  const payload = findResponse<{ created?: Record<string, { id: string }> }>(res.methodResponses, callId);
  const emailId = payload?.created?.[createId]?.id;
  if (!emailId) throw new Error("Invite email failed");
  return emailId;
}

/** Sends one calendar mail per guest. The guest's mail client draws the reply buttons. */
export async function sendCalendarMessages(auth: AuthState, event: InviteEvent, method: InviteMethod): Promise<void> {
  const guests = event.guests.map((guest) => guest.trim()).filter((guest) => guest.includes("@"));
  if (!event.uid.trim() || !event.organizerEmail.includes("@") || guests.length === 0) return;

  const scheme = currentScheme();
  const identity = await getOrCreateIdentity({
    apiUrl: auth.session.apiUrl,
    authHeader: auth.authHeader,
    accountId: auth.accountId,
    email: event.organizerEmail,
    name: inviteBrandName(scheme)
  });
  const draftsMailboxId = await getDraftsMailboxId({
    apiUrl: auth.session.apiUrl,
    authHeader: auth.authHeader,
    accountId: auth.accountId
  });
  const sentMailboxId = await getSentMailboxId({
    apiUrl: auth.session.apiUrl,
    authHeader: auth.authHeader,
    accountId: auth.accountId
  });

  for (const guest of guests) {
    const emailId = await createInviteEmail({
      auth,
      draftsMailboxId,
      fromName: inviteBrandName(scheme),
      event,
      guest,
      method,
      scheme
    });
    await sendEmailSubmission({
      apiUrl: auth.session.apiUrl,
      authHeader: auth.authHeader,
      accountId: auth.accountId,
      identity,
      emailId,
      draftsMailboxId,
      sentMailboxId,
      to: guest
    });
  }
}
