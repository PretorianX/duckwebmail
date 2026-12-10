import { findResponse, generateCallId, isErrorResponse, jmapRequest, type JmapMethodResponse } from "./client";
import { JmapCannotCalculateChangesError } from "./email";
import { recordLocalMutationState, recordServerState } from "./stateTracker";

export const JMAP_CORE = "urn:ietf:params:jmap:core";
export const JMAP_MAIL = "urn:ietf:params:jmap:mail";

export interface JmapMailbox {
  id: string;
  name: string;
  parentId?: string | null;
  role?: string | null;
  sortOrder?: number;
  totalEmails?: number;
  unreadEmails?: number;
}

interface MailboxGetResponse {
  accountId: string;
  state?: string;
  list: JmapMailbox[];
  notFound?: string[];
}

interface MailboxSetError {
  type: string;
  description?: string;
}

interface MailboxSetResponse {
  accountId: string;
  oldState?: string;
  newState?: string;
  created?: Record<string, { id: string }>;
  updated?: Record<string, unknown>;
  destroyed?: string[];
  notCreated?: Record<string, MailboxSetError>;
  notUpdated?: Record<string, MailboxSetError>;
  notDestroyed?: Record<string, MailboxSetError>;
}

function assertMailboxGetResponse(value: unknown): MailboxGetResponse {
  if (!value || typeof value !== "object") {
    throw new Error("Invalid JMAP response: Mailbox/get payload is not an object");
  }
  const v = value as Partial<MailboxGetResponse>;
  if (!Array.isArray(v.list)) {
    throw new Error("Invalid JMAP response: Mailbox/get missing list");
  }
  return v as MailboxGetResponse;
}

function assertMailboxSetResponse(value: unknown): MailboxSetResponse {
  if (!value || typeof value !== "object") {
    throw new Error("Invalid JMAP response: Mailbox/set payload is not an object");
  }
  const v = value as Partial<MailboxSetResponse>;
  if (typeof v.accountId !== "string" || v.accountId.length === 0) {
    throw new Error("Invalid JMAP response: Mailbox/set missing accountId");
  }
  return v as MailboxSetResponse;
}

function getErrorText(methodResponses: JmapMethodResponse[]): string | null {
  const err = methodResponses.find((r) => isErrorResponse(r));
  if (!err) return null;
  const payload = err[1] ?? {};
  const type = typeof payload === "object" && payload ? String((payload as Record<string, unknown>).type ?? "error") : "error";
  const description =
    typeof payload === "object" && payload ? String((payload as Record<string, unknown>).description ?? "") : "";
  return description ? `${type}: ${description}` : type;
}

const MAILBOX_PROPERTIES = ["id", "name", "parentId", "role", "sortOrder", "totalEmails", "unreadEmails"];

type CacheEntry = { sessionState?: string; state?: string; mailboxes: JmapMailbox[]; fetchedAtMs: number };
const mailboxCache = new Map<string, CacheEntry>();
const mailboxInFlight = new Map<string, Promise<{ mailboxes: JmapMailbox[]; sessionState?: string; state?: string }>>();

function cacheKey(apiUrl: string, accountId: string): string {
  return `${apiUrl}|${accountId}`;
}

export async function getMailboxes(params: {
  apiUrl: string;
  authHeader: string;
  accountId: string;
  force?: boolean;
}): Promise<{ mailboxes: JmapMailbox[]; sessionState?: string; state?: string }> {
  const key = cacheKey(params.apiUrl, params.accountId);
  if (!params.force) {
    const cached = mailboxCache.get(key);
    if (cached) return { mailboxes: cached.mailboxes, sessionState: cached.sessionState, state: cached.state };
    const pending = mailboxInFlight.get(key);
    if (pending) return pending;
  }

  const request = (async () => {
    const callId = generateCallId("mbx");
    const res = await jmapRequest(params.apiUrl, params.authHeader, [JMAP_CORE, JMAP_MAIL], [
      [
        "Mailbox/get",
        {
          accountId: params.accountId,
          properties: MAILBOX_PROPERTIES
        },
        callId
      ]
    ]);

    const errText = getErrorText(res.methodResponses);
    if (errText) throw new Error(`Mailbox/get failed: ${errText}`);

    const payload = findResponse(res.methodResponses, callId);
    if (!payload) throw new Error("Mailbox/get failed: missing response payload");

    const parsed = assertMailboxGetResponse(payload);
    const state = typeof parsed.state === "string" ? parsed.state : undefined;
    if (state) recordServerState(params.apiUrl, params.accountId, "Mailbox", state);
    mailboxCache.set(key, { mailboxes: parsed.list, sessionState: res.sessionState, state, fetchedAtMs: Date.now() });
    return { mailboxes: parsed.list, sessionState: res.sessionState, state };
  })();

  if (!params.force) {
    mailboxInFlight.set(key, request);
    try {
      return await request;
    } finally {
      if (mailboxInFlight.get(key) === request) mailboxInFlight.delete(key);
    }
  }

  return request;
}

function throwIfCannotCalculateChanges(methodResponses: JmapMethodResponse[]): void {
  for (const response of methodResponses) {
    if (!isErrorResponse(response)) continue;
    const payload = response[1];
    const type = payload && typeof payload === "object" ? (payload as { type?: unknown }).type : undefined;
    if (type === "cannotCalculateChanges") throw new JmapCannotCalculateChangesError();
  }
}

function stringIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((id): id is string => typeof id === "string");
}

interface MailboxChangesPayload {
  oldState?: unknown;
  newState?: unknown;
  hasMoreChanges?: unknown;
  created?: unknown;
  updated?: unknown;
  destroyed?: unknown;
  updatedProperties?: unknown;
}

function assertMailboxChangesResponse(value: unknown): {
  oldState: string;
  newState: string;
  hasMoreChanges: boolean;
  created: string[];
  updated: string[];
  destroyed: string[];
  updatedProperties: string[] | null;
} {
  if (!value || typeof value !== "object") {
    throw new Error("Invalid JMAP response: Mailbox/changes payload is not an object");
  }
  const parsed = value as MailboxChangesPayload;
  if (typeof parsed.oldState !== "string" || typeof parsed.newState !== "string") {
    throw new Error("Invalid JMAP response: Mailbox/changes missing state");
  }
  const updatedProperties = Array.isArray(parsed.updatedProperties)
    ? parsed.updatedProperties.filter((item): item is string => typeof item === "string")
    : null;
  return {
    oldState: parsed.oldState,
    newState: parsed.newState,
    hasMoreChanges: parsed.hasMoreChanges === true,
    created: stringIds(parsed.created),
    updated: stringIds(parsed.updated),
    destroyed: stringIds(parsed.destroyed),
    updatedProperties
  };
}

function mailboxListFrom(methodResponses: JmapMethodResponse[], callId: string): JmapMailbox[] {
  const payload = findResponse(methodResponses, callId);
  if (!payload) return [];
  return assertMailboxGetResponse(payload).list;
}

export async function mailboxChanges(params: {
  apiUrl: string;
  authHeader: string;
  accountId: string;
  sinceState: string;
}): Promise<{
  oldState: string;
  newState: string;
  hasMoreChanges: boolean;
  created: string[];
  updated: string[];
  destroyed: string[];
  updatedProperties: string[] | null;
  changedMailboxes: JmapMailbox[];
}> {
  const res = await jmapRequest(params.apiUrl, params.authHeader, [JMAP_CORE, JMAP_MAIL], [
    ["Mailbox/changes", { accountId: params.accountId, sinceState: params.sinceState }, "c1"],
    [
      "Mailbox/get",
      {
        accountId: params.accountId,
        properties: MAILBOX_PROPERTIES,
        "#ids": { resultOf: "c1", name: "Mailbox/changes", path: "/created" }
      },
      "c2"
    ],
    [
      "Mailbox/get",
      {
        accountId: params.accountId,
        properties: MAILBOX_PROPERTIES,
        "#ids": { resultOf: "c1", name: "Mailbox/changes", path: "/updated" }
      },
      "c3"
    ]
  ]);

  throwIfCannotCalculateChanges(res.methodResponses);
  const errText = getErrorText(res.methodResponses);
  if (errText) throw new Error(`Mailbox/changes failed: ${errText}`);

  const changesPayload = findResponse(res.methodResponses, "c1");
  if (!changesPayload) throw new Error("Mailbox/changes failed: missing response payload");
  const changes = assertMailboxChangesResponse(changesPayload);

  const changedById = new Map<string, JmapMailbox>();
  for (const mailbox of mailboxListFrom(res.methodResponses, "c2")) changedById.set(mailbox.id, mailbox);
  for (const mailbox of mailboxListFrom(res.methodResponses, "c3")) changedById.set(mailbox.id, mailbox);

  recordServerState(params.apiUrl, params.accountId, "Mailbox", changes.newState);
  mailboxCache.delete(cacheKey(params.apiUrl, params.accountId));

  return { ...changes, changedMailboxes: [...changedById.values()] };
}

function rememberMailboxMutationState(apiUrl: string, accountId: string, newState: string | undefined): void {
  if (typeof newState === "string") recordLocalMutationState(apiUrl, accountId, "Mailbox", newState);
}

function mailboxSetErrorToMessage(err: MailboxSetError): string {
  return err.description ? `${err.type}: ${err.description}` : err.type;
}

export async function createMailbox(params: {
  apiUrl: string;
  authHeader: string;
  accountId: string;
  name: string;
  parentId?: string | null;
}): Promise<{ mailboxId: string; newState?: string }> {
  const callId = generateCallId("mbxset");
  const createId = generateCallId("create");

  const res = await jmapRequest(params.apiUrl, params.authHeader, [JMAP_CORE, JMAP_MAIL], [
    [
      "Mailbox/set",
      {
        accountId: params.accountId,
        create: {
          [createId]: {
            name: params.name,
            ...(params.parentId ? { parentId: params.parentId } : {})
          }
        }
      },
      callId
    ]
  ]);

  const errText = getErrorText(res.methodResponses);
  if (errText) throw new Error(`Mailbox/set failed: ${errText}`);

  const payload = findResponse(res.methodResponses, callId);
  if (!payload) throw new Error("Mailbox/set failed: missing response payload");

  const parsed = assertMailboxSetResponse(payload);
  const notCreated = parsed.notCreated?.[createId];
  if (notCreated) throw new Error(`Create folder failed: ${mailboxSetErrorToMessage(notCreated)}`);

  const mailboxId = parsed.created?.[createId]?.id;
  if (!mailboxId) throw new Error("Create folder failed: missing created id");

  mailboxCache.delete(cacheKey(params.apiUrl, params.accountId));
  rememberMailboxMutationState(params.apiUrl, params.accountId, parsed.newState);
  return { mailboxId, newState: parsed.newState };
}

export async function renameMailbox(params: {
  apiUrl: string;
  authHeader: string;
  accountId: string;
  mailboxId: string;
  name: string;
}): Promise<{ newState?: string }> {
  const callId = generateCallId("mbxset");

  const res = await jmapRequest(params.apiUrl, params.authHeader, [JMAP_CORE, JMAP_MAIL], [
    [
      "Mailbox/set",
      {
        accountId: params.accountId,
        update: {
          [params.mailboxId]: {
            name: params.name
          }
        }
      },
      callId
    ]
  ]);

  const errText = getErrorText(res.methodResponses);
  if (errText) throw new Error(`Mailbox/set failed: ${errText}`);

  const payload = findResponse(res.methodResponses, callId);
  if (!payload) throw new Error("Mailbox/set failed: missing response payload");

  const parsed = assertMailboxSetResponse(payload);
  const notUpdated = parsed.notUpdated?.[params.mailboxId];
  if (notUpdated) throw new Error(`Rename folder failed: ${mailboxSetErrorToMessage(notUpdated)}`);

  mailboxCache.delete(cacheKey(params.apiUrl, params.accountId));
  rememberMailboxMutationState(params.apiUrl, params.accountId, parsed.newState);
  return { newState: parsed.newState };
}

export async function moveMailbox(params: {
  apiUrl: string;
  authHeader: string;
  accountId: string;
  mailboxId: string;
  parentId: string | null;
}): Promise<{ newState?: string }> {
  const callId = generateCallId("mbxset");

  const res = await jmapRequest(params.apiUrl, params.authHeader, [JMAP_CORE, JMAP_MAIL], [
    [
      "Mailbox/set",
      {
        accountId: params.accountId,
        update: {
          [params.mailboxId]: {
            parentId: params.parentId
          }
        }
      },
      callId
    ]
  ]);

  const errText = getErrorText(res.methodResponses);
  if (errText) throw new Error(`Mailbox/set failed: ${errText}`);

  const payload = findResponse(res.methodResponses, callId);
  if (!payload) throw new Error("Mailbox/set failed: missing response payload");

  const parsed = assertMailboxSetResponse(payload);
  const notUpdated = parsed.notUpdated?.[params.mailboxId];
  if (notUpdated) throw new Error(`Move folder failed: ${mailboxSetErrorToMessage(notUpdated)}`);

  mailboxCache.delete(cacheKey(params.apiUrl, params.accountId));
  rememberMailboxMutationState(params.apiUrl, params.accountId, parsed.newState);
  return { newState: parsed.newState };
}

export async function deleteMailbox(params: {
  apiUrl: string;
  authHeader: string;
  accountId: string;
  mailboxId: string;
}): Promise<{ newState?: string }> {
  const callId = generateCallId("mbxset");

  const res = await jmapRequest(params.apiUrl, params.authHeader, [JMAP_CORE, JMAP_MAIL], [
    [
      "Mailbox/set",
      {
        accountId: params.accountId,
        destroy: [params.mailboxId]
      },
      callId
    ]
  ]);

  const errText = getErrorText(res.methodResponses);
  if (errText) throw new Error(`Mailbox/set failed: ${errText}`);

  const payload = findResponse(res.methodResponses, callId);
  if (!payload) throw new Error("Mailbox/set failed: missing response payload");

  const parsed = assertMailboxSetResponse(payload);
  const notDestroyed = parsed.notDestroyed?.[params.mailboxId];
  if (notDestroyed) throw new Error(`Delete folder failed: ${mailboxSetErrorToMessage(notDestroyed)}`);

  mailboxCache.delete(cacheKey(params.apiUrl, params.accountId));
  rememberMailboxMutationState(params.apiUrl, params.accountId, parsed.newState);
  return { newState: parsed.newState };
}

