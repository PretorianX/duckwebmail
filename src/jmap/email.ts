import { findResponse, generateCallId, isErrorResponse, jmapRequest, type JmapMethodResponse } from "./client";
import { JMAP_CORE, JMAP_MAIL } from "./mailbox";
import { recordLocalMutationState, recordServerState } from "./stateTracker";

export interface JmapEmailAddress {
  name?: string | null;
  email: string;
}

export interface JmapEmailBodyValue {
  value: string;
  isTruncated?: boolean;
  isEncodingProblem?: boolean;
}

export interface JmapEmailBodyPart {
  partId: string;
  blobId?: string;
  size?: number;
  name?: string;
  type?: string;
  charset?: string;
  disposition?: string;
  cid?: string;
  subParts?: JmapEmailBodyPart[];
}

export interface JmapEmailSummary {
  id: string;
  /**
   * Blob id of the whole message in RFC822 form.
   * Can be used with the JMAP download URL template to download `.eml`.
   */
  blobId?: string;
  subject?: string;
  from?: JmapEmailAddress[];
  to?: JmapEmailAddress[];
  receivedAt?: string;
  preview?: string;
  keywords?: Record<string, boolean>;
  mailboxIds?: Record<string, boolean>;
  hasAttachment?: boolean;
  /** RFC822 Message-ID header values. */
  messageId?: string[];
  /** RFC822 References header values. */
  references?: string[];
}

export interface JmapEmailFull extends JmapEmailSummary {
  htmlBody?: JmapEmailBodyPart[];
  textBody?: JmapEmailBodyPart[];
  bodyValues?: Record<string, JmapEmailBodyValue>;
  bodyStructure?: JmapEmailBodyPart;
}

interface EmailQueryResponse {
  accountId: string;
  queryState?: string;
  canCalculateChanges?: boolean;
  ids: string[];
  position?: number;
  total?: number;
}

interface EmailGetResponse<TEmail = JmapEmailSummary> {
  accountId: string;
  state?: string;
  list: TEmail[];
  notFound?: string[];
}

export class JmapCannotCalculateChangesError extends Error {
  constructor(message = "JMAP server cannot calculate changes") {
    super(message);
    this.name = "JmapCannotCalculateChangesError";
  }
}

function throwIfCannotCalculateChanges(methodResponses: JmapMethodResponse[]): void {
  for (const response of methodResponses) {
    if (!isErrorResponse(response)) continue;
    const payload = response[1];
    const type = payload && typeof payload === "object" ? (payload as { type?: unknown }).type : undefined;
    if (type === "cannotCalculateChanges") {
      throw new JmapCannotCalculateChangesError();
    }
  }
}

function rememberEmailMutationState(
  apiUrl: string,
  accountId: string,
  methodResponses: JmapMethodResponse[],
  callId: string
): void {
  const payload = findResponse(methodResponses, callId);
  if (!payload || typeof payload !== "object") return;
  const newState = (payload as { newState?: unknown }).newState;
  if (typeof newState === "string") recordLocalMutationState(apiUrl, accountId, "Email", newState);
}

function rememberEmailServerState(apiUrl: string, accountId: string, state: unknown): string | undefined {
  if (typeof state !== "string") return undefined;
  recordServerState(apiUrl, accountId, "Email", state);
  return state;
}

const summaryListStates = new WeakMap<JmapEmailSummary[], string>();

export function emailSummaryListState(list: readonly JmapEmailSummary[]): string | undefined {
  return summaryListStates.get(list as JmapEmailSummary[]);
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

function assertEmailQueryResponse(value: unknown): EmailQueryResponse {
  if (!value || typeof value !== "object") {
    throw new Error("Invalid JMAP response: Email/query payload is not an object");
  }
  const v = value as Partial<EmailQueryResponse>;
  if (!Array.isArray(v.ids)) {
    throw new Error("Invalid JMAP response: Email/query missing ids");
  }
  return v as EmailQueryResponse;
}

function assertEmailGetResponse<TEmail>(value: unknown): EmailGetResponse<TEmail> {
  if (!value || typeof value !== "object") {
    throw new Error("Invalid JMAP response: Email/get payload is not an object");
  }
  const v = value as Partial<EmailGetResponse<TEmail>>;
  if (!Array.isArray(v.list)) {
    throw new Error("Invalid JMAP response: Email/get missing list");
  }
  return v as EmailGetResponse<TEmail>;
}

type ListCacheEntry = {
  mailboxesKey: string;
  queryState?: string;
  total?: number;
  emails: JmapEmailSummary[];
  fetchedAtMs: number;
};

const emailListCache = new Map<string, ListCacheEntry>();

type BodyCacheEntry = {
  key: string;
  html?: string;
  text?: string;
  bodyStructure?: JmapEmailBodyPart;
  fetchedAtMs: number;
};

const emailBodyCache = new Map<string, BodyCacheEntry>();

/**
 * Build the JMAP filter object for Email/query.
 * - If no search query is provided, just filter by mailbox.
 * - If a search query is provided, search across from/to/subject/body.
 * 
 * Note: Stalwart may not support the `text` filter for FTS.
 * Use OR conditions to search across multiple fields.
 */
function buildEmailQueryFilter(mailboxId: string, query?: string, includeBody?: boolean): Record<string, unknown> {
  const trimmedQuery = (query ?? "").trim();
  if (trimmedQuery === "") {
    return { inMailbox: mailboxId };
  }

  const queryConditions: Array<Record<string, unknown>> = [{ from: trimmedQuery }, { to: trimmedQuery }, { subject: trimmedQuery }];
  if (includeBody) queryConditions.push({ body: trimmedQuery });

  // Use OR conditions to search across multiple fields
  // This is more compatible with Stalwart's current JMAP implementation
  return {
    operator: "AND",
    conditions: [
      { inMailbox: mailboxId },
      {
        operator: "OR",
        conditions: queryConditions
      }
    ]
  };
}

export async function listEmailSummariesInMailbox(params: {
  apiUrl: string;
  authHeader: string;
  accountId: string;
  mailboxId: string;
  limit?: number;
  force?: boolean;
  /** Optional search query to filter by from/to/subject (and optionally body). */
  query?: string;
  /** If true, also search message body text. */
  includeBody?: boolean;
}): Promise<{ emails: JmapEmailSummary[]; total?: number; queryState?: string }> {
  const limit = params.limit ?? 50;
  const normalizedQuery = (params.query ?? "").trim().toLowerCase();
  const bodyFlag = params.includeBody ? 1 : 0;
  const cacheKey = `${params.apiUrl}|${params.accountId}|${params.mailboxId}|${limit}|q=${normalizedQuery}|body=${bodyFlag}`;

  if (!params.force) {
    const cached = emailListCache.get(cacheKey);
    if (cached) return { emails: cached.emails, total: cached.total, queryState: cached.queryState };
  }

  const queryCallId = generateCallId("emlq");
  const getCallId = generateCallId("emlg");

  const filter = buildEmailQueryFilter(params.mailboxId, params.query, params.includeBody);

  const res = await jmapRequest(params.apiUrl, params.authHeader, [JMAP_CORE, JMAP_MAIL], [
    [
      "Email/query",
      {
        accountId: params.accountId,
        filter,
        sort: [{ property: "receivedAt", isAscending: false }],
        position: 0,
        limit
      },
      queryCallId
    ],
    [
      "Email/get",
      {
        accountId: params.accountId,
        properties: [
          "id",
          "blobId",
          "subject",
          "from",
          "to",
          "receivedAt",
          "preview",
          "keywords",
          "hasAttachment",
          "messageId",
          "references"
        ],
        "#ids": { resultOf: queryCallId, name: "Email/query", path: "/ids" }
      },
      getCallId
    ]
  ]);

  const errText = getErrorText(res.methodResponses);
  if (errText) throw new Error(`Email listing failed: ${errText}`);

  const queryPayload = findResponse(res.methodResponses, queryCallId);
  if (!queryPayload) throw new Error("Email/query failed: missing response payload");
  const query = assertEmailQueryResponse(queryPayload);

  const getPayload = findResponse(res.methodResponses, getCallId);
  if (!getPayload) throw new Error("Email/get failed: missing response payload");
  const get = assertEmailGetResponse<JmapEmailSummary>(getPayload);

  emailListCache.set(cacheKey, {
    mailboxesKey: `${params.apiUrl}|${params.accountId}|${params.mailboxId}`,
    queryState: query.queryState,
    total: query.total,
    emails: get.list,
    fetchedAtMs: Date.now()
  });

  return { emails: get.list, total: query.total, queryState: query.queryState };
}

function pickFirstBodyValue(email: JmapEmailFull): { html?: string; text?: string } {
  const values = email.bodyValues ?? {};
  const htmlPartId = email.htmlBody?.[0]?.partId;
  const textPartId = email.textBody?.[0]?.partId;

  const html = htmlPartId ? values[htmlPartId]?.value : undefined;
  const text = textPartId ? values[textPartId]?.value : undefined;

  return { html, text };
}

export async function getEmailBody(params: {
  apiUrl: string;
  authHeader: string;
  accountId: string;
  emailId: string;
  force?: boolean;
}): Promise<{ html?: string; text?: string; bodyStructure?: JmapEmailBodyPart }> {
  const cacheKey = `${params.apiUrl}|${params.accountId}|${params.emailId}`;

  if (!params.force) {
    const cached = emailBodyCache.get(cacheKey);
    if (cached) return { html: cached.html, text: cached.text, bodyStructure: cached.bodyStructure };
  }

  const callId = generateCallId("body");
  const res = await jmapRequest(params.apiUrl, params.authHeader, [JMAP_CORE, JMAP_MAIL], [
    [
      "Email/get",
      {
        accountId: params.accountId,
        ids: [params.emailId],
        properties: ["id", "htmlBody", "textBody", "bodyValues", "bodyStructure"],
        fetchTextBodyValues: true,
        fetchHTMLBodyValues: true,
        maxBodyValueBytes: 1024 * 512
      },
      callId
    ]
  ]);

  const errText = getErrorText(res.methodResponses);
  if (errText) throw new Error(`Email body load failed: ${errText}`);

  const payload = findResponse(res.methodResponses, callId);
  if (!payload) throw new Error("Email/get failed: missing response payload");
  const parsed = assertEmailGetResponse<JmapEmailFull>(payload);
  const email = parsed.list[0];
  if (!email) throw new Error("Email/get returned no email");

  const body = pickFirstBodyValue(email);
  const out = { ...body, bodyStructure: email.bodyStructure };
  emailBodyCache.set(cacheKey, { key: cacheKey, html: body.html, text: body.text, bodyStructure: email.bodyStructure, fetchedAtMs: Date.now() });
  return out;
}

export function formatAddressList(value: JmapEmailAddress[] | undefined): string {
  if (!value || value.length === 0) return "";
  return value
    .map((a) => {
      const name = (a.name ?? "").trim();
      const email = (a.email ?? "").trim();
      if (name && email) return `${name} <${email}>`;
      return email || name;
    })
    .filter((s) => s.trim().length > 0)
    .join(", ");
}

/**
 * Format sender for message list view: display name only (no email address).
 * Rules:
 * - Prefer parsed displayName when present
 * - If only raw string exists, strip everything from the first < onward and trim
 * - If result becomes empty, fallback to email local-part (before @)
 * - Remove wrapping quotes
 * - Never show angle brackets in list view
 */
export function formatSenderForList(value: JmapEmailAddress[] | undefined): string {
  if (!value || value.length === 0) return "";
  
  // Take first sender only for list view
  const first = value[0];
  if (!first) return "";
  
  const name = (first.name ?? "").trim();
  const email = (first.email ?? "").trim();
  
  // Prefer display name if present
  if (name) {
    // Remove quotes if present
    let displayName = name.replace(/^["']|["']$/g, "");
    // Strip anything after < if present
    const angleIndex = displayName.indexOf("<");
    if (angleIndex >= 0) {
      displayName = displayName.substring(0, angleIndex).trim();
    }
    if (displayName) return displayName;
  }
  
  // Fallback to email local-part (before @)
  if (email) {
    const atIndex = email.indexOf("@");
    if (atIndex > 0) {
      return email.substring(0, atIndex);
    }
    return email;
  }
  
  return "";
}

export function isUnread(keywords: Record<string, boolean> | undefined): boolean {
  // JMAP: $seen means "read".
  return !(keywords && keywords["$seen"] === true);
}

export function isStarred(keywords: Record<string, boolean> | undefined): boolean {
  return !!(keywords && keywords["$flagged"] === true);
}

type KeywordValue = boolean | null;

/**
 * Mark an email as read by setting the $seen keyword.
 * Returns true if the update succeeded.
 */
export async function markEmailAsRead(params: {
  apiUrl: string;
  authHeader: string;
  accountId: string;
  emailId: string;
}): Promise<boolean> {
  const callId = generateCallId("seen");
  const res = await jmapRequest(params.apiUrl, params.authHeader, [JMAP_CORE, JMAP_MAIL], [
    [
      "Email/set",
      {
        accountId: params.accountId,
        update: {
          [params.emailId]: {
            "keywords/$seen": true
          }
        }
      },
      callId
    ]
  ]);

  const errText = getErrorText(res.methodResponses);
  if (errText) {
    console.error("[JMAP] markEmailAsRead failed:", errText);
    return false;
  }

  rememberEmailMutationState(params.apiUrl, params.accountId, res.methodResponses, callId);
  return true;
}

/**
 * Mark an email as unread by removing the $seen keyword.
 * Returns true if the update succeeded.
 */
export async function markEmailAsUnread(params: {
  apiUrl: string;
  authHeader: string;
  accountId: string;
  emailId: string;
}): Promise<boolean> {
  const callId = generateCallId("unseen");
  const res = await jmapRequest(params.apiUrl, params.authHeader, [JMAP_CORE, JMAP_MAIL], [
    [
      "Email/set",
      {
        accountId: params.accountId,
        update: {
          [params.emailId]: {
            // PatchObject: set to null to remove the keyword key from the map.
            "keywords/$seen": null as KeywordValue
          }
        }
      },
      callId
    ]
  ]);

  const errText = getErrorText(res.methodResponses);
  if (errText) {
    console.error("[JMAP] markEmailAsUnread failed:", errText);
    return false;
  }

  rememberEmailMutationState(params.apiUrl, params.accountId, res.methodResponses, callId);
  return true;
}

/**
 * Set/unset $flagged keyword (star).
 * Returns true if the update succeeded.
 */
export async function setEmailStarred(params: {
  apiUrl: string;
  authHeader: string;
  accountId: string;
  emailId: string;
  starred: boolean;
}): Promise<boolean> {
  const callId = generateCallId("flag");
  const keywordPatch: KeywordValue = params.starred ? true : null;
  const res = await jmapRequest(params.apiUrl, params.authHeader, [JMAP_CORE, JMAP_MAIL], [
    [
      "Email/set",
      {
        accountId: params.accountId,
        update: {
          [params.emailId]: {
            "keywords/$flagged": keywordPatch
          }
        }
      },
      callId
    ]
  ]);

  const errText = getErrorText(res.methodResponses);
  if (errText) {
    console.error("[JMAP] setEmailStarred failed:", errText);
    return false;
  }

  rememberEmailMutationState(params.apiUrl, params.accountId, res.methodResponses, callId);
  return true;
}

/**
 * Permanently delete an email by destroying it.
 * Returns true if the destroy succeeded.
 */
export async function destroyEmail(params: {
  apiUrl: string;
  authHeader: string;
  accountId: string;
  emailId: string;
}): Promise<boolean> {
  const callId = generateCallId("edel");
  const res = await jmapRequest(params.apiUrl, params.authHeader, [JMAP_CORE, JMAP_MAIL], [
    [
      "Email/set",
      {
        accountId: params.accountId,
        destroy: [params.emailId]
      },
      callId
    ]
  ]);

  const errText = getErrorText(res.methodResponses);
  if (errText) {
    console.error("[JMAP] destroyEmail failed:", errText);
    return false;
  }

  const payload = findResponse(res.methodResponses, callId) as unknown;
  if (payload && typeof payload === "object") {
    const setResponse = payload as { notDestroyed?: Record<string, unknown> };
    if (setResponse.notDestroyed?.[params.emailId]) {
      console.error("[JMAP] destroyEmail: email not destroyed:", params.emailId);
      return false;
    }
  }

  rememberEmailMutationState(params.apiUrl, params.accountId, res.methodResponses, callId);
  return true;
}

type MailboxIdPatchValue = boolean | null;

/**
 * Move an email from one mailbox to another (remove from "fromMailboxId", add to "toMailboxId").
 *
 * Note: JMAP allows an Email to be in multiple mailboxes. This function performs a "move"
 * semantics (remove from source, add to destination).
 */
export async function moveEmailToMailbox(params: {
  apiUrl: string;
  authHeader: string;
  accountId: string;
  emailId: string;
  fromMailboxId: string;
  toMailboxId: string;
}): Promise<void> {
  if (params.fromMailboxId === params.toMailboxId) return;

  const callId = generateCallId("emlmove");
  const res = await jmapRequest(params.apiUrl, params.authHeader, [JMAP_CORE, JMAP_MAIL], [
    [
      "Email/set",
      {
        accountId: params.accountId,
        update: {
          [params.emailId]: {
            // PatchObject: set to null to remove mailboxIds key from the map.
            [`mailboxIds/${params.fromMailboxId}`]: null as MailboxIdPatchValue,
            [`mailboxIds/${params.toMailboxId}`]: true as MailboxIdPatchValue
          }
        }
      },
      callId
    ]
  ]);

  const errText = getErrorText(res.methodResponses);
  if (errText) throw new Error(`Move email failed: ${errText}`);

  rememberEmailMutationState(params.apiUrl, params.accountId, res.methodResponses, callId);
  // Ensure subsequent list loads are fresh (push may arrive later / not at all on some servers).
  clearEmailListCacheForAccount({ apiUrl: params.apiUrl, accountId: params.accountId });
}

/**
 * Clear the email list cache (e.g. when a StateChange is received).
 */
export function clearEmailListCache(): void {
  emailListCache.clear();
}

export function clearEmailListCacheForAccount(params: { apiUrl: string; accountId: string }): void {
  const prefix = `${params.apiUrl}|${params.accountId}|`;
  for (const key of emailListCache.keys()) {
    if (key.startsWith(prefix)) emailListCache.delete(key);
  }
}

export function clearEmailBodyCacheForAccount(params: { apiUrl: string; accountId: string }): void {
  const prefix = `${params.apiUrl}|${params.accountId}|`;
  for (const key of emailBodyCache.keys()) {
    if (key.startsWith(prefix)) emailBodyCache.delete(key);
  }
}

/**
 * Query a window of email IDs from a mailbox using JMAP Email/query.
 * Returns IDs, queryState, total count, and whether changes can be calculated.
 */
export async function emailQueryWindow(params: {
  apiUrl: string;
  authHeader: string;
  accountId: string;
  mailboxId: string;
  query?: string;
  includeBody?: boolean;
  position: number;
  limit: number;
}): Promise<{ ids: string[]; queryState?: string; total?: number; canCalculateChanges?: boolean }> {
  const filter = buildEmailQueryFilter(params.mailboxId, params.query, params.includeBody);

  const callId = generateCallId("emlqwin");
  const res = await jmapRequest(params.apiUrl, params.authHeader, [JMAP_CORE, JMAP_MAIL], [
    [
      "Email/query",
      {
        accountId: params.accountId,
        filter,
        sort: [{ property: "receivedAt", isAscending: false }],
        position: params.position,
        limit: params.limit
      },
      callId
    ]
  ]);

  const errText = getErrorText(res.methodResponses);
  if (errText) throw new Error(`Email/query window failed: ${errText}`);

  const payload = findResponse(res.methodResponses, callId);
  if (!payload) throw new Error("Email/query window failed: missing response payload");
  const query = assertEmailQueryResponse(payload);

  return {
    ids: query.ids,
    queryState: query.queryState,
    total: query.total,
    canCalculateChanges: query.canCalculateChanges
  };
}

/**
 * Fetch email summaries by their IDs using JMAP Email/get.
 * Returns the account state and the list of email summaries.
 */
export async function emailGetSummariesWithState(params: {
  apiUrl: string;
  authHeader: string;
  accountId: string;
  ids: string[];
}): Promise<{ state?: string; list: JmapEmailSummary[] }> {
  if (params.ids.length === 0) return { list: [] };

  const callId = generateCallId("emlget");
  const res = await jmapRequest(params.apiUrl, params.authHeader, [JMAP_CORE, JMAP_MAIL], [
    [
      "Email/get",
      {
        accountId: params.accountId,
        properties: [
          "id",
          "blobId",
          "subject",
          "from",
          "to",
          "receivedAt",
          "preview",
          "keywords",
          "hasAttachment",
          "messageId",
          "references"
        ],
        ids: params.ids
      },
      callId
    ]
  ]);

  throwIfCannotCalculateChanges(res.methodResponses);
  const errText = getErrorText(res.methodResponses);
  if (errText) throw new Error(`Email/get summaries failed: ${errText}`);

  const payload = findResponse(res.methodResponses, callId);
  if (!payload) throw new Error("Email/get summaries failed: missing response payload");
  const get = assertEmailGetResponse<JmapEmailSummary>(payload);
  const state = rememberEmailServerState(params.apiUrl, params.accountId, get.state);
  if (state) summaryListStates.set(get.list, state);

  return { state, list: get.list };
}

/**
 * Fetch email summaries by their IDs using JMAP Email/get.
 * Returns the list of email summaries.
 */
export async function emailGetSummariesByIds(params: {
  apiUrl: string;
  authHeader: string;
  accountId: string;
  ids: string[];
}): Promise<JmapEmailSummary[]> {
  const { list } = await emailGetSummariesWithState(params);
  return list;
}

export interface JmapEmailMutable {
  id: string;
  keywords?: Record<string, boolean>;
  mailboxIds?: Record<string, boolean>;
}

/**
 * Fetch keyword and mailbox membership for the given email ids.
 */
export async function emailGetMutableProps(params: {
  apiUrl: string;
  authHeader: string;
  accountId: string;
  ids: string[];
}): Promise<{ state?: string; list: JmapEmailMutable[] }> {
  if (params.ids.length === 0) return { list: [] };

  const callId = generateCallId("emlmut");
  const res = await jmapRequest(params.apiUrl, params.authHeader, [JMAP_CORE, JMAP_MAIL], [
    [
      "Email/get",
      {
        accountId: params.accountId,
        properties: ["id", "keywords", "mailboxIds"],
        ids: params.ids
      },
      callId
    ]
  ]);

  throwIfCannotCalculateChanges(res.methodResponses);
  const errText = getErrorText(res.methodResponses);
  if (errText) throw new Error(`Email/get mutable props failed: ${errText}`);

  const payload = findResponse(res.methodResponses, callId);
  if (!payload) throw new Error("Email/get mutable props failed: missing response payload");
  const get = assertEmailGetResponse<JmapEmailMutable>(payload);
  const state = rememberEmailServerState(params.apiUrl, params.accountId, get.state);

  return { state, list: get.list };
}

interface EmailChangesResponse {
  oldState?: string;
  newState?: string;
  hasMoreChanges?: boolean;
  created?: unknown;
  updated?: unknown;
  destroyed?: unknown;
}

function stringIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((id): id is string => typeof id === "string");
}

function assertEmailChangesResponse(value: unknown): {
  oldState: string;
  newState: string;
  hasMoreChanges: boolean;
  created: string[];
  updated: string[];
  destroyed: string[];
} {
  if (!value || typeof value !== "object") {
    throw new Error("Invalid JMAP response: Email/changes payload is not an object");
  }
  const v = value as EmailChangesResponse;
  if (typeof v.oldState !== "string" || typeof v.newState !== "string") {
    throw new Error("Invalid JMAP response: Email/changes missing state");
  }
  return {
    oldState: v.oldState,
    newState: v.newState,
    hasMoreChanges: v.hasMoreChanges === true,
    created: stringIds(v.created),
    updated: stringIds(v.updated),
    destroyed: stringIds(v.destroyed)
  };
}

/**
 * List email creations, updates, and deletions since a state token.
 */
export async function emailChanges(params: {
  apiUrl: string;
  authHeader: string;
  accountId: string;
  sinceState: string;
  maxChanges?: number;
}): Promise<{
  oldState: string;
  newState: string;
  hasMoreChanges: boolean;
  created: string[];
  updated: string[];
  destroyed: string[];
}> {
  const callId = generateCallId("emlchg");
  const args: Record<string, unknown> = {
    accountId: params.accountId,
    sinceState: params.sinceState
  };
  if (typeof params.maxChanges === "number") args.maxChanges = params.maxChanges;

  const res = await jmapRequest(params.apiUrl, params.authHeader, [JMAP_CORE, JMAP_MAIL], [["Email/changes", args, callId]]);

  throwIfCannotCalculateChanges(res.methodResponses);
  const errText = getErrorText(res.methodResponses);
  if (errText) throw new Error(`Email/changes failed: ${errText}`);

  const payload = findResponse(res.methodResponses, callId);
  if (!payload) throw new Error("Email/changes failed: missing response payload");
  const changes = assertEmailChangesResponse(payload);
  recordServerState(params.apiUrl, params.accountId, "Email", changes.newState);
  return changes;
}

interface EmailQueryChangesResponse {
  accountId: string;
  oldQueryState: string;
  newQueryState: string;
  added?: Array<{ id: string; index?: number; position?: number }>;
  removed?: string[];
  total?: number;
}

function assertEmailQueryChangesResponse(value: unknown): EmailQueryChangesResponse {
  if (!value || typeof value !== "object") {
    throw new Error("Invalid JMAP response: Email/queryChanges payload is not an object");
  }
  const v = value as Partial<EmailQueryChangesResponse>;
  if (typeof v.oldQueryState !== "string" || typeof v.newQueryState !== "string") {
    throw new Error("Invalid JMAP response: Email/queryChanges missing queryState");
  }
  return v as EmailQueryChangesResponse;
}

/**
 * Query changes to an email list using JMAP Email/queryChanges.
 * Returns the new queryState, added IDs (with positions), and removed IDs.
 */
export async function emailQueryChanges(params: {
  apiUrl: string;
  authHeader: string;
  accountId: string;
  mailboxId: string;
  query?: string;
  includeBody?: boolean;
  queryState: string;
}): Promise<{ newQueryState: string; added: Array<{ id: string; position: number }>; removed: string[]; total?: number }> {
  const filter = buildEmailQueryFilter(params.mailboxId, params.query, params.includeBody);

  const callId = generateCallId("emlqchg");
  const res = await jmapRequest(params.apiUrl, params.authHeader, [JMAP_CORE, JMAP_MAIL], [
    [
      "Email/queryChanges",
      {
        accountId: params.accountId,
        filter,
        sort: [{ property: "receivedAt", isAscending: false }],
        sinceQueryState: params.queryState
      },
      callId
    ]
  ]);

  throwIfCannotCalculateChanges(res.methodResponses);
  const errText = getErrorText(res.methodResponses);
  if (errText) throw new Error(`Email/queryChanges failed: ${errText}`);

  const payload = findResponse(res.methodResponses, callId);
  if (!payload) throw new Error("Email/queryChanges failed: missing response payload");
  const changes = assertEmailQueryChangesResponse(payload);

  return {
    newQueryState: changes.newQueryState,
    added: (changes.added ?? []).map((item) => ({
      ...item,
      position:
        typeof item.position === "number"
          ? item.position
          : typeof item.index === "number"
            ? item.index
            : 0
    })),
    removed: changes.removed ?? [],
    total: changes.total
  };
}
