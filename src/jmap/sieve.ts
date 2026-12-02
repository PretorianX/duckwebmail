import {
  compileSievePreview,
  type SieveFilterRule,
  type SieveForwardConfig,
  type SieveVacationConfig
} from "@pretorianx/mailduck-design-system";
import type { AuthState } from "../auth/AuthContext";
import { findResponse, generateCallId, jmapRequest } from "./client";
import type { JmapSession } from "./normalizeSession";

export const JMAP_CORE_CAPABILITY = "urn:ietf:params:jmap:core";
export const JMAP_SIEVE_CAPABILITY = "urn:ietf:params:jmap:sieve";
export const JMAP_VACATION_CAPABILITY = "urn:ietf:params:jmap:vacationresponse";

export const MANAGED_SCRIPT_NAME = "mailduck";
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

export function hasJmapSieveCapability(
  session: JmapSession,
  accountId: string
): boolean {
  const accountCaps = session.accounts?.[accountId]?.accountCapabilities ?? {};
  return Boolean(
    session.capabilities?.[JMAP_SIEVE_CAPABILITY] ||
      accountCaps[JMAP_SIEVE_CAPABILITY]
  );
}

export function hasJmapVacationCapability(
  session: JmapSession,
  accountId: string
): boolean {
  const accountCaps = session.accounts?.[accountId]?.accountCapabilities ?? {};
  return Boolean(
    session.capabilities?.[JMAP_VACATION_CAPABILITY] ||
      accountCaps[JMAP_VACATION_CAPABILITY]
  );
}

export function serializeManagedSieveScript(state: MailduckSieveState): string {
  const encoded = encodeURIComponent(JSON.stringify(state));
  const compiled = compileSievePreview(state);
  return `${STATE_COMMENT_PREFIX}${encoded}\n${compiled.script}`;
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

function buildBlobDownloadUrl(
  downloadTemplate: string,
  accountId: string,
  blobId: string,
  name: string
): string {
  return downloadTemplate
    .replace("{accountId}", encodeURIComponent(accountId))
    .replace("{blobId}", encodeURIComponent(blobId))
    .replace("{name}", encodeURIComponent(name))
    .replace("{type}", encodeURIComponent("application/sieve"));
}

async function uploadSieveBlob(
  auth: AuthState,
  scriptText: string
): Promise<string> {
  const uploadUrl = auth.session.uploadUrl.replace(
    "{accountId}",
    encodeURIComponent(auth.accountId)
  );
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
      list.find((s) => s.name === MANAGED_SCRIPT_NAME) ??
      list.find((s) => s.isActive) ??
      list[0];

    const dlUrl = buildBlobDownloadUrl(
      auth.session.downloadUrl,
      auth.accountId,
      preferred.blobId,
      `${preferred.name}.sieve`
    );
    const blobRes = await fetch(dlUrl, {
      headers: { Authorization: auth.authHeader }
    });
    if (!blobRes.ok) {
      return cached ?? DEFAULT_SIEVE_STATE;
    }

    const scriptContent = await blobRes.text();
    const embedded = parseEmbeddedSieveState(scriptContent);
    if (embedded) {
      writeLocalCache(auth.accountId, embedded);
      return embedded;
    }

    // Preserve unmanaged custom scripts safely as a readOnly rule!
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
    return;
  }

  const scriptText = serializeManagedSieveScript(state);
  const blobId = await uploadSieveBlob(auth, scriptText);

  const getCallId = generateCallId("sieveList");
  const listRes = await jmapRequest(
    auth.session.apiUrl,
    auth.authHeader,
    [JMAP_CORE_CAPABILITY, JMAP_SIEVE_CAPABILITY],
    [["SieveScript/get", { accountId: auth.accountId }, getCallId]]
  );
  const existing = (
    findResponse<{ list?: JmapSieveScriptItem[] }>(
      listRes.methodResponses,
      getCallId
    )?.list ?? []
  ).find((s) => s.name === MANAGED_SCRIPT_NAME);

  const hasActiveAutomation =
    state.filters.some((f) => f.enabled) ||
    state.vacation.enabled ||
    state.forwarding.enabled;

  const setCallId = generateCallId("sieveSet");
  const setArgs: Record<string, unknown> = {
    accountId: auth.accountId
  };

  if (existing) {
    setArgs.update = {
      [existing.id]: { blobId }
    };
    if (hasActiveAutomation) {
      setArgs.onSuccessActivateScript = existing.id;
    } else if (existing.isActive) {
      setArgs.onSuccessDeactivateScript = true;
    }
  } else {
    setArgs.create = {
      mailduck: {
        name: MANAGED_SCRIPT_NAME,
        blobId
      }
    };
    if (hasActiveAutomation) {
      setArgs.onSuccessActivateScript = "#mailduck";
    }
  }

  await jmapRequest(
    auth.session.apiUrl,
    auth.authHeader,
    [JMAP_CORE_CAPABILITY, JMAP_SIEVE_CAPABILITY],
    [["SieveScript/set", setArgs, setCallId]]
  );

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
                subject: state.vacation.subject || null,
                textBody: state.vacation.body || null,
                fromDate:
                  state.vacation.scheduleEnabled && state.vacation.startDate
                    ? `${state.vacation.startDate}T00:00:00Z`
                    : null,
                toDate:
                  state.vacation.scheduleEnabled && state.vacation.endDate
                    ? `${state.vacation.endDate}T23:59:59Z`
                    : null
              }
            }
          },
          vacCallId
        ]
      ]
    ).catch(() => undefined);
  }
}

export async function validateSieveScriptOnServer(
  auth: AuthState | null,
  scriptText: string
): Promise<void> {
  if (!auth || !hasJmapSieveCapability(auth.session, auth.accountId)) return;
  const blobId = await uploadSieveBlob(auth, scriptText);
  const callId = generateCallId("sieveValidate");
  await jmapRequest(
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
}
