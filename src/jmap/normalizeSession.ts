/**
 * Stalwart returns absolute URLs in the JMAP session (e.g. https://localhost:10443/jmap).
 * We need to normalize them to same-origin path-only URLs so that requests go through the Vite proxy.
 */

export interface JmapSession {
  apiUrl: string;
  downloadUrl: string;
  uploadUrl: string;
  eventSourceUrl?: string;
  webSocketUrl?: string;
  accounts: Record<string, JmapAccount>;
  primaryAccounts?: Record<string, string>;
  capabilities: Record<string, unknown>;
  state?: string;
}

export interface JmapAccount {
  name: string;
  isPersonal?: boolean;
  isReadOnly?: boolean;
  accountCapabilities?: Record<string, unknown>;
}

const SAME_ORIGIN_PATH_ERROR = "JMAP URL must be a same-origin path";
const UNSAFE_SCHEME = /^(?:javascript|data|vbscript):/i;

function assertSafePath(path: string): string {
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("\\")) {
    throw new Error(SAME_ORIGIN_PATH_ERROR);
  }
  return path;
}

function toPathOnly(url: string): string {
  const trimmed = url.trim();
  if (UNSAFE_SCHEME.test(trimmed) || trimmed.startsWith("//") || trimmed.includes("\\")) {
    throw new Error(SAME_ORIGIN_PATH_ERROR);
  }
  try {
    const parsed = new URL(trimmed, window.location.origin);
    const protocol = parsed.protocol.toLowerCase();
    if (protocol === "javascript:" || protocol === "data:" || protocol === "vbscript:") {
      throw new Error(SAME_ORIGIN_PATH_ERROR);
    }
    return assertSafePath(parsed.pathname + parsed.search + parsed.hash);
  } catch (error) {
    if (error instanceof Error && error.message === SAME_ORIGIN_PATH_ERROR) {
      throw error;
    }
    if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
      return trimmed;
    }
    throw new Error(SAME_ORIGIN_PATH_ERROR);
  }
}

function toPathOnlyPreserveTemplate(url: string): string {
  // JMAP upload/download URLs are often URI templates containing `{...}` placeholders.
  // Using URL() will percent-encode `{` and `}` into `%7B`/`%7D`, breaking later substitution.
  const pathOnly = toPathOnly(url);
  return pathOnly.replace(/%7B/gi, "{").replace(/%7D/gi, "}");
}

/**
 * Extract WebSocket URL from JMAP session.
 * Stalwart puts it in capabilities["urn:ietf:params:jmap:websocket"].url
 */
function extractWebSocketUrl(session: JmapSession): string | undefined {
  // First check top-level webSocketUrl (some servers might use this)
  if (session.webSocketUrl) {
    return session.webSocketUrl;
  }

  // Check capabilities for urn:ietf:params:jmap:websocket
  const wsCapability = session.capabilities?.["urn:ietf:params:jmap:websocket"];
  if (wsCapability && typeof wsCapability === "object") {
    const url = (wsCapability as Record<string, unknown>).url;
    if (typeof url === "string") {
      return url;
    }
  }

  return undefined;
}

export function normalizeSession(session: JmapSession): JmapSession {
  const webSocketUrl = extractWebSocketUrl(session);

  return {
    ...session,
    apiUrl: toPathOnly(session.apiUrl),
    downloadUrl: toPathOnlyPreserveTemplate(session.downloadUrl),
    uploadUrl: toPathOnlyPreserveTemplate(session.uploadUrl),
    eventSourceUrl: session.eventSourceUrl ? toPathOnlyPreserveTemplate(session.eventSourceUrl) : undefined,
    webSocketUrl: webSocketUrl ? toPathOnly(webSocketUrl) : undefined
  };
}

export function getPrimaryMailAccountId(session: JmapSession): string | null {
  // Try primaryAccounts first
  if (session.primaryAccounts) {
    const mailAccountId = session.primaryAccounts["urn:ietf:params:jmap:mail"];
    if (mailAccountId && session.accounts[mailAccountId]) {
      return mailAccountId;
    }
  }
  // Fall back to first account with mail capability
  for (const [accountId, account] of Object.entries(session.accounts)) {
    if (account.accountCapabilities?.["urn:ietf:params:jmap:mail"]) {
      return accountId;
    }
  }
  // Fall back to first account
  const firstAccountId = Object.keys(session.accounts)[0];
  return firstAccountId ?? null;
}

export function getPrimarySubmissionAccountId(session: JmapSession): string | null {
  // Try primaryAccounts first
  if (session.primaryAccounts) {
    const submissionAccountId = session.primaryAccounts["urn:ietf:params:jmap:submission"];
    if (submissionAccountId && session.accounts[submissionAccountId]) {
      return submissionAccountId;
    }
  }

  // Otherwise pick an account that advertises the submission capability.
  for (const [accountId, account] of Object.entries(session.accounts)) {
    if (account.accountCapabilities?.["urn:ietf:params:jmap:submission"]) {
      return accountId;
    }
  }

  return null;
}
