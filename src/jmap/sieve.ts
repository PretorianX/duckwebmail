import {
  compileSievePreview,
  type SieveFilterRule,
  type SieveForwardConfig,
  type SieveVacationConfig
} from "@pretorianx/mailduck-design-system";
import type { AuthState } from "../auth/AuthContext";
import { buildJmapDownloadUrl } from "../routes/mail/utils";
import { findResponse, generateCallId, isErrorResponse, jmapRequest } from "./client";
import { buildUploadUrl } from "./compose";
import type { JmapSession } from "./normalizeSession";

export const JMAP_CORE_CAPABILITY = "urn:ietf:params:jmap:core";
export const JMAP_SIEVE_CAPABILITY = "urn:ietf:params:jmap:sieve";
export const JMAP_VACATION_CAPABILITY = "urn:ietf:params:jmap:vacationresponse";

export const MANAGED_SCRIPT_NAME = "mailduck";
export const MANAGED_FALLBACK_SCRIPT_NAME = "mailduck-managed";
const STATE_COMMENT_PREFIX = "# mailduck-state: ";
const LOCAL_STORAGE_PREFIX = "duckwebmail:sieve:";

export interface MailduckSieveState {
  filters: SieveFilterRule[];
  vacation: SieveVacationConfig;
  forwarding: SieveForwardConfig;
}

export const DEFAULT_SIEVE_STATE: MailduckSieveState = {
  filters: [],
  vacation: {
    enabled: false,
    subject: "Out of office: ${subject}",
    body: "",
    responseIntervalDays: 3,
    runBeforeFilters: false,
    scheduleEnabled: false,
    startDate: "",
    endDate: "",
    hoursEnabled: false,
    startTime: "18:00",
    endTime: "09:00",
    weekdaysEnabled: false,
    weekdays: ["mon", "tue", "wed", "thu", "fri"]
  },
  forwarding: {
    enabled: false,
    addresses: [],
    keepCopy: true,
    runBeforeFilters: true
  }
};

interface JmapSieveScriptItem {
  id: string;
  name: string;
  blobId: string;
  isActive?: boolean;
}

interface JmapSieveSetPayload {
  created?: Record<string, { id: string }>;
  updated?: Record<string, unknown>;
  notCreated?: Record<string, { type?: string; description?: string }>;
  notUpdated?: Record<string, { type?: string; description?: string }>;
}

export function hasJmapSieveCapability(
  session: JmapSession | undefined,
  accountId: string
): boolean {
  if (!session) return false;
  const accountCaps = session.accounts?.[accountId]?.accountCapabilities ?? {};
  return Boolean(
    session.capabilities?.[JMAP_SIEVE_CAPABILITY] ||
      accountCaps[JMAP_SIEVE_CAPABILITY]
  );
}

export function hasJmapVacationCapability(
  session: JmapSession | undefined,
  accountId: string
): boolean {
  if (!session) return false;
  const accountCaps = session.accounts?.[accountId]?.accountCapabilities ?? {};
  return Boolean(
    session.capabilities?.[JMAP_VACATION_CAPABILITY] ||
      accountCaps[JMAP_VACATION_CAPABILITY]
  );
}

function extractAndStripSieveRequires(source: string): {
  extensions: string[];
  body: string;
} {
  const extensions: string[] = [];
  const requireRegex = /^\s*require\s+((?:\[[\s\S]*?\]|"(?:[^"\\]|\\.)*"))\s*;/gim;
  const body = source.replace(requireRegex, (_full, group: string) => {
    const strRegex = /"((?:[^"\\]|\\.)*)"/g;
    let match: RegExpExecArray | null = strRegex.exec(group);
    while (match) {
      if (match[1]) extensions.push(match[1]);
      match = strRegex.exec(group);
    }
    return "";
  });
  return { extensions, body: body.trim() };
}

export function serializeManagedSieveScript(state: MailduckSieveState): string {
  const encoded = encodeURIComponent(JSON.stringify(state));
  const extraExtensions = new Set<string>();
  const normalizedFilters = state.filters.map((rule) => {
    if (!rule.readOnly || !rule.sieveSource) return rule;
    const { extensions, body } = extractAndStripSieveRequires(rule.sieveSource);
    if (rule.enabled) {
      for (const ext of extensions) extraExtensions.add(ext);
    }
    return { ...rule, sieveSource: body };
  });

  const compiled = compileSievePreview({
    ...state,
    filters: normalizedFilters
  });

  const mergedExtensions = Array.from(
    new Set([...compiled.extensions, ...extraExtensions])
  ).sort();

  let scriptBody = compiled.script;
  if (extraExtensions.size > 0 && mergedExtensions.length > 0) {
    const reqLine = `require [${mergedExtensions.map((e) => `"${e}"`).join(", ")}];`;
    if (/^require\s+\[[^\]]*\];/m.test(scriptBody)) {
      scriptBody = scriptBody.replace(/^require\s+\[[^\]]*\];/m, reqLine);
    } else {
      scriptBody = `${reqLine}\n\n${scriptBody}`;
    }
  }

  return `${STATE_COMMENT_PREFIX}${encoded}\n${scriptBody}`;
}

export function parseEmbeddedSieveState(
  scriptContent: string
): MailduckSieveState | null {
  const firstLine = scriptContent.split(/\r?\n/, 1)[0] ?? "";
  if (!firstLine.startsWith(STATE_COMMENT_PREFIX)) return null;
  try {
    const rawJson = decodeURIComponent(
      firstLine.slice(STATE_COMMENT_PREFIX.length).trim()
    );
    const parsed = JSON.parse(rawJson) as Partial<MailduckSieveState>;
    if (!parsed || !Array.isArray(parsed.filters)) return null;
    return {
      filters: parsed.filters,
      vacation: {
        ...DEFAULT_SIEVE_STATE.vacation,
        ...(parsed.vacation ?? {})
      },
      forwarding: {
        ...DEFAULT_SIEVE_STATE.forwarding,
        ...(parsed.forwarding ?? {})
      }
    };
  } catch {
    return null;
  }
}

function readLocalCache(accountId: string): MailduckSieveState | null {
  try {
    const raw = localStorage.getItem(`${LOCAL_STORAGE_PREFIX}${accountId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<MailduckSieveState>;
    if (!parsed || !Array.isArray(parsed.filters)) return null;
    return {
      filters: parsed.filters,
      vacation: {
        ...DEFAULT_SIEVE_STATE.vacation,
        ...(parsed.vacation ?? {})
      },
      forwarding: {
        ...DEFAULT_SIEVE_STATE.forwarding,
        ...(parsed.forwarding ?? {})
      }
    };
  } catch {
    return null;
  }
}

function writeLocalCache(accountId: string, state: MailduckSieveState): void {
  try {
    localStorage.setItem(
      `${LOCAL_STORAGE_PREFIX}${accountId}`,
      JSON.stringify(state)
    );
  } catch {
    // ignore storage quota errors
  }
}

async function downloadScriptText(
  auth: AuthState,
  item: JmapSieveScriptItem
): Promise<string | null> {
  const dlUrl = buildJmapDownloadUrl(auth.session.downloadUrl, {
    accountId: auth.accountId,
    blobId: item.blobId,
    name: `${item.name || "filter"}.sieve`,
    type: "application/sieve"
  });
  const blobRes = await fetch(dlUrl, {
    headers: { Authorization: auth.authHeader }
  });
  if (!blobRes.ok) return null;
  return blobRes.text();
}

async function uploadSieveBlob(
  auth: AuthState,
  scriptText: string,
  scriptName = `${MANAGED_SCRIPT_NAME}.sieve`
): Promise<string> {
  const uploadUrl = buildUploadUrl({
    uploadUrlTemplate: auth.session.uploadUrl,
    accountId: auth.accountId,
    type: "application/sieve",
    name: scriptName
  });
  const res = await fetch(uploadUrl, {
    method: "POST",
    headers: {
      Authorization: auth.authHeader,
      "Content-Type": "application/sieve; charset=utf-8"
    },
    body: scriptText
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Failed to upload Sieve blob: ${res.status} ${errText}`);
  }
  const data = (await res.json()) as { blobId?: string };
  if (!data.blobId) {
    throw new Error("Upload response missing blobId");
  }
  return data.blobId;
}

export function toLocalCalendarBoundaryIso(
  dateStr: string,
  boundary: "start" | "end"
): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const local =
    boundary === "start"
      ? new Date(year, month, day, 0, 0, 0, 0)
      : new Date(year, month, day, 23, 59, 59, 999);
  if (Number.isNaN(local.getTime())) return null;
  return local.toISOString();
}

function sanitizePlainVacationSubject(subject: string): string | null {
  const cleaned = subject
    .replace(/\$\{subject\}/gi, "")
    .replace(/:\s*$/, "")
    .trim();
  return cleaned || null;
}

export async function loadSieveState(
  auth: AuthState | null
): Promise<MailduckSieveState> {
  if (!auth) return DEFAULT_SIEVE_STATE;
  const cached = readLocalCache(auth.accountId);

  if (!hasJmapSieveCapability(auth.session, auth.accountId)) {
    return cached ?? DEFAULT_SIEVE_STATE;
  }

  try {
    const callId = generateCallId("sieveGet");
    const response = await jmapRequest(
      auth.session.apiUrl,
      auth.authHeader,
      [JMAP_CORE_CAPABILITY, JMAP_SIEVE_CAPABILITY],
      [["SieveScript/get", { accountId: auth.accountId }, callId]]
    );
    const payload = findResponse<{ list?: JmapSieveScriptItem[] }>(
      response.methodResponses,
      callId
    );
    const list = payload?.list ?? [];
    if (list.length === 0) {
      return cached ?? DEFAULT_SIEVE_STATE;
    }

    const preferred =
      list.find((s) => s.name === MANAGED_FALLBACK_SCRIPT_NAME) ??
      list.find((s) => s.name === MANAGED_SCRIPT_NAME) ??
      list.find((s) => s.isActive) ??
      list[0];

    const scriptContent = await downloadScriptText(auth, preferred);
    if (scriptContent === null) {
      return cached ?? DEFAULT_SIEVE_STATE;
    }

    const embedded = parseEmbeddedSieveState(scriptContent);
    if (embedded) {
      writeLocalCache(auth.accountId, embedded);
      return embedded;
    }

    // Preserve unmanaged custom scripts safely as a readOnly rule whose source stays compiled when active.
    return {
      ...DEFAULT_SIEVE_STATE,
      filters: [
        {
          id: `server-${preferred.id}`,
          name: preferred.name || "Server Sieve script",
          enabled: Boolean(preferred.isActive ?? true),
          matchMode: "all",
          conditions: [],
          actions: [],
          stopProcessing: true,
          readOnly: true,
          sieveSource: scriptContent
        }
      ]
    };
  } catch {
    return cached ?? DEFAULT_SIEVE_STATE;
  }
}

export async function saveSieveState(
  auth: AuthState | null,
  state: MailduckSieveState
): Promise<void> {
  if (!auth) return;
  writeLocalCache(auth.accountId, state);

  if (!hasJmapSieveCapability(auth.session, auth.accountId)) {
    // Only fall back to JMAP VacationResponse when JMAP Sieve is unavailable,
    // avoiding duplicate vacation replies from both Sieve and VacationResponse.
    if (hasJmapVacationCapability(auth.session, auth.accountId)) {
      const vacCallId = generateCallId("vacSet");
      await jmapRequest(
        auth.session.apiUrl,
        auth.authHeader,
        [JMAP_CORE_CAPABILITY, JMAP_VACATION_CAPABILITY],
        [
          [
            "VacationResponse/set",
            {
              accountId: auth.accountId,
              update: {
                singleton: {
                  isEnabled: state.vacation.enabled,
                  subject: sanitizePlainVacationSubject(state.vacation.subject),
                  textBody: state.vacation.body || null,
                  fromDate:
                    state.vacation.scheduleEnabled && state.vacation.startDate
                      ? toLocalCalendarBoundaryIso(state.vacation.startDate, "start")
                      : null,
                  toDate:
                    state.vacation.scheduleEnabled && state.vacation.endDate
                      ? toLocalCalendarBoundaryIso(state.vacation.endDate, "end")
                      : null
                }
              }
            },
            vacCallId
          ]
        ]
      );
    }
    return;
  }

  const getCallId = generateCallId("sieveList");
  const listRes = await jmapRequest(
    auth.session.apiUrl,
    auth.authHeader,
    [JMAP_CORE_CAPABILITY, JMAP_SIEVE_CAPABILITY],
    [["SieveScript/get", { accountId: auth.accountId }, getCallId]]
  );
  const scripts =
    findResponse<{ list?: JmapSieveScriptItem[] }>(
      listRes.methodResponses,
      getCallId
    )?.list ?? [];

  const fallbackManaged = scripts.find(
    (s) => s.name === MANAGED_FALLBACK_SCRIPT_NAME
  );
  const primaryNamed = scripts.find((s) => s.name === MANAGED_SCRIPT_NAME);

  let targetExisting: JmapSieveScriptItem | undefined = fallbackManaged;
  let targetCreateName = MANAGED_SCRIPT_NAME;

  if (!targetExisting && primaryNamed) {
    const primaryText = await downloadScriptText(auth, primaryNamed);
    if (primaryText === null) {
      throw new Error(
        `Failed to download existing script "${MANAGED_SCRIPT_NAME}" for update`
      );
    }
    if (parseEmbeddedSieveState(primaryText)) {
      targetExisting = primaryNamed;
    } else {
      // Never overwrite a hand-authored script that happens to be named "mailduck".
      targetCreateName = MANAGED_FALLBACK_SCRIPT_NAME;
    }
  }

  const scriptText = serializeManagedSieveScript(state);
  const blobId = await uploadSieveBlob(
    auth,
    scriptText,
    `${targetExisting?.name ?? targetCreateName}.sieve`
  );

  const hasActiveAutomation =
    state.filters.some((f) => f.enabled) ||
    state.vacation.enabled ||
    state.forwarding.enabled;

  const setCallId = generateCallId("sieveSet");
  const setArgs: Record<string, unknown> = {
    accountId: auth.accountId
  };

  if (targetExisting) {
    setArgs.update = {
      [targetExisting.id]: { blobId }
    };
    if (hasActiveAutomation) {
      setArgs.onSuccessActivateScript = targetExisting.id;
    } else if (targetExisting.isActive) {
      setArgs.onSuccessDeactivateScript = true;
    }
  } else {
    setArgs.create = {
      managed: {
        name: targetCreateName,
        blobId
      }
    };
    if (hasActiveAutomation) {
      setArgs.onSuccessActivateScript = "#managed";
    }
  }

  const setRes = await jmapRequest(
    auth.session.apiUrl,
    auth.authHeader,
    [JMAP_CORE_CAPABILITY, JMAP_SIEVE_CAPABILITY],
    [["SieveScript/set", setArgs, setCallId]]
  );

  const errResp = setRes.methodResponses.find((r) => isErrorResponse(r));
  if (errResp) {
    throw new Error("Failed to save Sieve script on server");
  }
  const setPayload = findResponse<JmapSieveSetPayload>(
    setRes.methodResponses,
    setCallId
  );
  if (
    (setPayload?.notCreated && Object.keys(setPayload.notCreated).length > 0) ||
    (setPayload?.notUpdated && Object.keys(setPayload.notUpdated).length > 0)
  ) {
    throw new Error("Server rejected Sieve script update");
  }
}

export interface SieveServerValidationResult {
  valid: boolean;
  error?: string;
}

export async function validateSieveScriptOnServer(
  auth: AuthState | null,
  scriptText: string
): Promise<SieveServerValidationResult> {
  if (!auth || !hasJmapSieveCapability(auth.session, auth.accountId)) {
    return { valid: true };
  }
  const blobId = await uploadSieveBlob(auth, scriptText, "validate.sieve");
  const callId = generateCallId("sieveValidate");
  const res = await jmapRequest(
    auth.session.apiUrl,
    auth.authHeader,
    [JMAP_CORE_CAPABILITY, JMAP_SIEVE_CAPABILITY],
    [
      [
        "SieveScript/validate",
        { accountId: auth.accountId, blobId },
        callId
      ]
    ]
  );

  const errResp = res.methodResponses.find((r) => isErrorResponse(r));
  if (errResp) {
    const errObj = errResp[1] as { type?: string; description?: string } | undefined;
    return {
      valid: false,
      error: errObj?.description || errObj?.type || "Sieve validation failed"
    };
  }

  const payload = findResponse<{
    error?: { type?: string; description?: string } | null;
  }>(res.methodResponses, callId);
  if (payload?.error) {
    return {
      valid: false,
      error:
        payload.error.description ||
        payload.error.type ||
        "Server reported a Sieve syntax error"
    };
  }
  return { valid: true };
}
