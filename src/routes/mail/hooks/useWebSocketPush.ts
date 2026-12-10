import { useCallback, useEffect, useRef, type MutableRefObject } from "react";
import { clearEmailListCacheForAccount, type JmapEmailSummary } from "../../../jmap/email";
import { markOtherMailboxesStale } from "../../../jmap/messageListStore";
import type { RealtimeChangeBatch } from "../../../jmap/realtimeManager";
import { useRealtime, useRealtimeSubscription } from "../../../realtime/RealtimeContext";
import type { LocalMutation } from "../../../realtime/crossTabBus";

type Auth = {
  session: { apiUrl: string; webSocketUrl?: string };
  authHeader: string;
  accountId: string;
} | null;

type LoadMailboxes = (opts?: { force?: boolean; silent?: boolean }) => Promise<void>;

type UseWebSocketPushParams = {
  auth: Auth;
  folderIdRef: MutableRefObject<string>;
  folderRoleRef: MutableRefObject<string | null>;
  loadMailboxes: LoadMailboxes;
  refreshHead?: () => Promise<readonly JmapEmailSummary[]>;
  syncMailboxesDelta?: () => Promise<void>;
  syncRealtimeChanges?: () => Promise<unknown>;
  refreshQuotasSilent?: () => void | Promise<void>;
};

const REALTIME_TYPES = ["Email", "Mailbox", "Quota"];

function syncMailboxes(current: UseWebSocketPushParams) {
  if (current.syncMailboxesDelta) {
    void current.syncMailboxesDelta();
    return;
  }
  void current.loadMailboxes({ force: true, silent: true });
}

function syncEmail(current: UseWebSocketPushParams) {
  if (!current.auth) return;
  clearEmailListCacheForAccount({
    apiUrl: current.auth.session.apiUrl,
    accountId: current.auth.accountId
  });
  const folderId = current.folderIdRef.current;
  if (folderId) {
    markOtherMailboxesStale(current.auth.session.apiUrl, current.auth.accountId, folderId);
    if (current.syncRealtimeChanges) void current.syncRealtimeChanges();
    else void current.refreshHead?.();
  }
  void current.refreshQuotasSilent?.();
}

function applyBatch(current: UseWebSocketPushParams, batch: RealtimeChangeBatch) {
  if (!current.auth) return;
  if (batch.dirtyTypes.has("Mailbox")) syncMailboxes(current);
  if (batch.dirtyTypes.has("Email")) syncEmail(current);
  if (batch.dirtyTypes.has("Quota")) void current.refreshQuotasSilent?.();
}

function applyLocalMutation(current: UseWebSocketPushParams, mutation: LocalMutation) {
  if (!current.auth) return;
  if (mutation.kind === "mailbox") syncMailboxes(current);
  if (mutation.kind === "email") syncEmail(current);
}

export function useWebSocketPush(params: UseWebSocketPushParams) {
  const paramsRef = useRef(params);
  paramsRef.current = params;
  const { subscribeLocalMutation } = useRealtime();

  const handleBatch = useCallback((batch: RealtimeChangeBatch) => {
    applyBatch(paramsRef.current, batch);
  }, []);

  useRealtimeSubscription(REALTIME_TYPES, handleBatch);

  useEffect(() => {
    return subscribeLocalMutation((mutation) => {
      applyLocalMutation(paramsRef.current, mutation);
    });
  }, [subscribeLocalMutation]);
}
