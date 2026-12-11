import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import {
  Alert,
  WebmailFilters,
  type SieveFilterRule,
  type SieveFolderOption,
  type SieveForwardConfig,
  type SieveMessageSeed,
  type SieveVacationConfig
} from "@pretorianx/mailduck-design-system";

import { AdSlot } from "../ads/AdSlot";
import { ModuleAdColumn } from "../ads/ModuleAdColumn";
import { useAuth } from "../auth/AuthContext";
import { getDeployEnv } from "../config/deployEnv";
import { getMailboxes, type JmapMailbox } from "../jmap/mailbox";
import {
  DEFAULT_SIEVE_STATE,
  loadSieveState,
  saveSieveState,
  validateSieveScriptOnServer,
  type MailduckSieveState
} from "../jmap/sieve";
import { useRealtimeSubscription } from "../realtime/RealtimeContext";
import ModuleShell from "../shared/ModuleShell";
import { useSignedInEmail } from "../shared/useSignedInEmail";
import ProfileMenu from "../shared/ProfileMenu";

const branding = getDeployEnv("VITE_LOGIN_BRANDING")?.trim() || "DuckWebmail";

interface FiltersRouteLocationState {
  seedMessage?: SieveMessageSeed;
}

// eslint-disable-next-line react-refresh/only-export-components
export function buildFolderOptions(mailboxes: JmapMailbox[]): SieveFolderOption[] {
  if (mailboxes.length === 0) {
    return [
      { id: "INBOX", name: "Inbox", depth: 0 },
      { id: "Archive", name: "Archive", depth: 0 },
      { id: "Junk", name: "Junk", depth: 0 },
      { id: "Trash", name: "Trash", depth: 0 }
    ];
  }

  const byId = new Map(mailboxes.map((m) => [m.id, m]));

  const resolveHierarchy = (mb: JmapMailbox): { path: string; depth: number } => {
    const segments = [mb.name];
    let depth = 0;
    let current = mb;
    const seen = new Set<string>([mb.id]);
    while (current.parentId && byId.has(current.parentId) && !seen.has(current.parentId)) {
      const parent = byId.get(current.parentId)!;
      seen.add(parent.id);
      depth += 1;
      const parentSegment =
        parent.role === "inbox" && !parent.parentId ? "INBOX" : parent.name;
      segments.unshift(parentSegment);
      current = parent;
    }
    const fullPath =
      mb.role === "inbox" && !mb.parentId ? "INBOX" : segments.join("/");
    return { path: fullPath, depth };
  };

  return mailboxes.map((mb) => {
    const { path, depth } = resolveHierarchy(mb);
    return {
      id: path,
      name: mb.name,
      depth
    };
  });
}

export default function FiltersPage() {
  const authCtx = useAuth();
  const auth = authCtx.activeAuth;
  const hasFullAuthProfile = Boolean(
    (authCtx as { activeProfile?: unknown }).activeProfile
  );
  const { email, copyEmail } = useSignedInEmail();
  const location = useLocation();
  const routeState = (location.state as FiltersRouteLocationState | null) ?? null;
  const seedMessage = useMemo(() => routeState?.seedMessage, [routeState]);

  const [sieveState, setSieveState] =
    useState<MailduckSieveState>(DEFAULT_SIEVE_STATE);
  const [folders, setFolders] = useState<SieveFolderOption[]>(() =>
    buildFolderOptions([])
  );
  const [saveError, setSaveError] = useState<string | null>(null);

  const stateRef = useRef<MailduckSieveState>(DEFAULT_SIEVE_STATE);
  const savingRef = useRef(false);
  const queuedSaveRef = useRef<MailduckSieveState | null>(null);

  const filtersBusy = useCallback(
    () => savingRef.current || queuedSaveRef.current !== null,
    []
  );

  const reloadFilters = useCallback(async () => {
    if (filtersBusy()) return;
    const canLoadMailboxes = Boolean(auth?.session?.apiUrl && auth.authHeader && auth.accountId);
    const [loadedSieve, mailboxResult] = await Promise.all([
      loadSieveState(auth),
      canLoadMailboxes && auth
        ? getMailboxes({
            apiUrl: auth.session.apiUrl,
            authHeader: auth.authHeader,
            accountId: auth.accountId
          }).catch(() => ({ mailboxes: [] as JmapMailbox[] }))
        : Promise.resolve({ mailboxes: [] as JmapMailbox[] })
    ]);
    if (filtersBusy()) return;
    stateRef.current = loadedSieve;
    setSieveState(loadedSieve);
    setFolders(buildFolderOptions(mailboxResult.mailboxes));
  }, [auth, filtersBusy]);

  useEffect(() => {
    void reloadFilters();
  }, [reloadFilters]);

  useRealtimeSubscription(["SieveScript"], () => {
    if (filtersBusy()) return;
    void reloadFilters();
  });

  const enqueueSave = useCallback(
    (nextState: MailduckSieveState) => {
      queuedSaveRef.current = nextState;
      if (savingRef.current) return;

      savingRef.current = true;
      const drain = async () => {
        try {
          while (queuedSaveRef.current) {
            const snapshot = queuedSaveRef.current;
            queuedSaveRef.current = null;
            try {
              await saveSieveState(auth, snapshot);
              setSaveError(null);
            } catch (err) {
              setSaveError(
                err instanceof Error
                  ? err.message
                  : "Failed to save filter changes to the server."
              );
            }
          }
        } finally {
          savingRef.current = false;
        }
      };
      void drain();
    },
    [auth]
  );

  const handleFiltersChange = (nextFilters: SieveFilterRule[]) => {
    const nextState: MailduckSieveState = {
      ...stateRef.current,
      filters: nextFilters
    };
    stateRef.current = nextState;
    setSieveState(nextState);
    enqueueSave(nextState);
  };

  const handleVacationSave = (nextVacation: SieveVacationConfig) => {
    const nextState: MailduckSieveState = {
      ...stateRef.current,
      vacation: nextVacation
    };
    stateRef.current = nextState;
    setSieveState(nextState);
    enqueueSave(nextState);
  };

  const handleForwardingSave = (nextForwarding: SieveForwardConfig) => {
    const nextState: MailduckSieveState = {
      ...stateRef.current,
      forwarding: nextForwarding
    };
    stateRef.current = nextState;
    setSieveState(nextState);
    enqueueSave(nextState);
  };

  return (
    <ModuleShell active="filters">
      {saveError ? (
        <div style={{ padding: "8px 16px 0" }}>
          <Alert variant="error">{saveError}</Alert>
        </div>
      ) : null}
      <ModuleAdColumn>
        <WebmailFilters
          sidebarExtra={<AdSlot placement="sidebar" />}
          showNavRail={false}
          brandTitle={branding}
          accountEmail={email ?? undefined}
          onAccountEmail={email ? copyEmail : undefined}
          headerTrailing={hasFullAuthProfile ? <ProfileMenu /> : undefined}
          initialFilters={sieveState.filters}
          initialVacation={sieveState.vacation}
          initialForwarding={sieveState.forwarding}
          initialSeedMessage={seedMessage}
          folders={folders}
          onFiltersChange={handleFiltersChange}
          onVacationSave={handleVacationSave}
          onForwardingSave={handleForwardingSave}
          onValidateScript={(script) => {
            void validateSieveScriptOnServer(auth, script)
              .then((result) => {
                setSaveError(
                  result.valid
                    ? null
                    : result.error ?? "Server rejected Sieve script."
                );
              })
              .catch((err) => {
                setSaveError(
                  err instanceof Error
                    ? err.message
                    : "Failed to validate Sieve script on server."
                );
              });
          }}
        />
      </ModuleAdColumn>
    </ModuleShell>
  );
}
