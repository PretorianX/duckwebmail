import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import {
  WebmailFilters,
  type SieveFilterRule,
  type SieveFolderOption,
  type SieveForwardConfig,
  type SieveMessageSeed,
  type SieveVacationConfig
} from "@pretorianx/mailduck-design-system";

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
import ModuleShell from "../shared/ModuleShell";
import ProfileMenu from "../shared/ProfileMenu";

const branding = getDeployEnv("VITE_LOGIN_BRANDING")?.trim() || "DuckWebmail";

interface FiltersRouteLocationState {
  seedMessage?: SieveMessageSeed;
}

function buildFolderOptions(mailboxes: JmapMailbox[]): SieveFolderOption[] {
  if (mailboxes.length === 0) {
    return [
      { id: "INBOX", name: "Inbox", depth: 0 },
      { id: "Archive", name: "Archive", depth: 0 },
      { id: "Junk", name: "Junk", depth: 0 },
      { id: "Trash", name: "Trash", depth: 0 }
    ];
  }

  const byId = new Map(mailboxes.map((m) => [m.id, m]));
  const computeDepth = (mb: JmapMailbox): number => {
    let depth = 0;
    let current = mb;
    const seen = new Set<string>();
    while (current.parentId && byId.has(current.parentId) && !seen.has(current.parentId)) {
      seen.add(current.parentId);
      depth += 1;
      current = byId.get(current.parentId)!;
    }
    return depth;
  };

  return mailboxes.map((mb) => ({
    // Sieve fileinto expects mailbox name/path rather than opaque internal IDs when role/name is used
    id: mb.role === "inbox" ? "INBOX" : mb.name,
    name: mb.name,
    depth: computeDepth(mb)
  }));
}

export default function FiltersPage() {
  const authCtx = useAuth();
  const auth = authCtx.activeAuth;
  const hasFullAuthProfile = Boolean(
    (authCtx as { activeProfile?: unknown }).activeProfile
  );
  const location = useLocation();
  const routeState = (location.state as FiltersRouteLocationState | null) ?? null;
  const seedMessage = useMemo(() => routeState?.seedMessage, [routeState]);

  const [sieveState, setSieveState] =
    useState<MailduckSieveState>(DEFAULT_SIEVE_STATE);
  const [folders, setFolders] = useState<SieveFolderOption[]>(() =>
    buildFolderOptions([])
  );
  const stateRef = useRef<MailduckSieveState>(DEFAULT_SIEVE_STATE);

  useEffect(() => {
    let cancelled = false;

    async function hydrate() {
      const canLoadMailboxes = Boolean(
        auth?.session?.apiUrl && auth.authHeader && auth.accountId
      );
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

      if (cancelled) return;
      stateRef.current = loadedSieve;
      setSieveState(loadedSieve);
      setFolders(buildFolderOptions(mailboxResult.mailboxes));
    }

    void hydrate();
    return () => {
      cancelled = true;
    };
  }, [auth]);

  const handleFiltersChange = (nextFilters: SieveFilterRule[]) => {
    const nextState: MailduckSieveState = {
      ...stateRef.current,
      filters: nextFilters
    };
    stateRef.current = nextState;
    setSieveState(nextState);
    void saveSieveState(auth, nextState).catch(() => undefined);
  };

  const handleVacationSave = (nextVacation: SieveVacationConfig) => {
    const nextState: MailduckSieveState = {
      ...stateRef.current,
      vacation: nextVacation
    };
    stateRef.current = nextState;
    setSieveState(nextState);
    void saveSieveState(auth, nextState).catch(() => undefined);
  };

  const handleForwardingSave = (nextForwarding: SieveForwardConfig) => {
    const nextState: MailduckSieveState = {
      ...stateRef.current,
      forwarding: nextForwarding
    };
    stateRef.current = nextState;
    setSieveState(nextState);
    void saveSieveState(auth, nextState).catch(() => undefined);
  };

  return (
    <ModuleShell active="filters">
      <WebmailFilters
        showNavRail={false}
        brandTitle={branding}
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
          void validateSieveScriptOnServer(auth, script).catch(() => undefined);
        }}
      />
    </ModuleShell>
  );
}
