/* eslint-disable react-refresh/only-export-components */
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { useAuth } from "../auth/AuthContext";
import { clearEmailBodyCacheForAccount, clearEmailListCacheForAccount } from "../jmap/email";
import { clearMailboxListStatesForAccount } from "../jmap/messageListStore";
import {
  JmapRealtimeManager,
  type RealtimeBatchHandler,
  type RealtimeChangeBatch,
  type RealtimeConnectionState
} from "../jmap/realtimeManager";
import { clearAccountStates } from "../jmap/stateTracker";
import {
  accountChannelKey,
  acquireRealtimeLeadership,
  CrossTabBus,
  type LocalMutation,
  type StateChangeBatch
} from "./crossTabBus";

export interface RealtimeApi {
  status: RealtimeConnectionState;
  subscribe: (types: string[], handler: RealtimeBatchHandler) => () => void;
  publishLocalMutation: (mutation: LocalMutation) => void;
  subscribeLocalMutation: (handler: (mutation: LocalMutation) => void) => () => void;
}

const disconnectedRealtime: RealtimeApi = {
  status: "offline",
  subscribe: () => () => {},
  publishLocalMutation: () => {},
  subscribeLocalMutation: () => () => {}
};

const RealtimeContext = createContext<RealtimeApi>(disconnectedRealtime);

type LocalSubscriber = { types: string[]; handler: RealtimeBatchHandler };

function filterBatch(batch: RealtimeChangeBatch, types: string[]): RealtimeChangeBatch | null {
  const wanted = new Set(types);
  const dirtyTypes = new Set<string>();
  const states: Record<string, string> = {};
  for (const typeName of batch.dirtyTypes) {
    if (!wanted.has(typeName)) continue;
    dirtyTypes.add(typeName);
    const state = batch.states[typeName];
    if (typeof state === "string") states[typeName] = state;
  }
  if (dirtyTypes.size === 0) return null;
  return { accountId: batch.accountId, dirtyTypes, states, source: batch.source };
}

function batchFromMessage(accountId: string, message: StateChangeBatch): RealtimeChangeBatch {
  return {
    accountId,
    dirtyTypes: new Set(message.dirtyTypes),
    states: message.states,
    source: message.source
  };
}

export function RealtimeProvider({ children }: { children: ReactNode }) {
  const { activeAuth } = useAuth();
  const [status, setStatus] = useState<RealtimeConnectionState>("offline");
  const [epoch, setEpoch] = useState(0);
  const managerRef = useRef<JmapRealtimeManager | null>(null);
  const busRef = useRef<CrossTabBus | null>(null);
  const leaderRef = useRef(false);
  const followersRef = useRef(new Set<LocalSubscriber>());

  useLayoutEffect(() => {
    if (!activeAuth) return undefined;
    const apiUrl = activeAuth.session.apiUrl;
    const accountId = activeAuth.accountId;
    const key = accountChannelKey(apiUrl, accountId);
    const bus = new CrossTabBus(key);
    busRef.current = bus;
    let manager: JmapRealtimeManager | null = null;
    let alive = true;
    leaderRef.current = false;
    const followers = followersRef.current;
    followers.clear();

    const unsubscribeChange = bus.subscribeStateChange((message) => {
      if (!alive || leaderRef.current) return;
      const batch = batchFromMessage(accountId, message);
      for (const subscriber of [...followers]) {
        const filtered = filterBatch(batch, subscriber.types);
        if (!filtered) continue;
        try {
          void subscriber.handler(filtered);
        } catch {
          // One listener must not block the others.
        }
      }
    });
    const unsubscribeStatus = bus.subscribeStatus((next) => {
      if (!alive || leaderRef.current) return;
      setStatus(next);
    });

    const release = acquireRealtimeLeadership(key, (isLeader) => {
      if (!alive) return;
      leaderRef.current = isLeader;
      if (isLeader) {
        if (!manager) {
          manager = new JmapRealtimeManager({
            apiUrl,
            accountId,
            authHeader: activeAuth.authHeader,
            session: activeAuth.session,
            onStateChange: (batch) => {
              bus.publishStateChangeBatch({
                dirtyTypes: [...batch.dirtyTypes],
                states: { ...batch.states },
                source: batch.source
              });
            },
            onStatusChange: (next) => {
              if (!alive) return;
              setStatus(next);
              bus.publishStatus(next);
            }
          });
          managerRef.current = manager;
          manager.start();
        }
      } else {
        manager?.stop();
        manager = null;
        managerRef.current = null;
        setStatus("offline");
      }
      setEpoch((value) => value + 1);
    });

    return () => {
      alive = false;
      leaderRef.current = false;
      unsubscribeChange();
      unsubscribeStatus();
      release();
      manager?.stop();
      managerRef.current = null;
      followers.clear();
      bus.close();
      busRef.current = null;
      clearAccountStates(apiUrl, accountId);
      clearMailboxListStatesForAccount(apiUrl, accountId);
      clearEmailListCacheForAccount({ apiUrl, accountId });
      clearEmailBodyCacheForAccount({ apiUrl, accountId });
    };
  }, [activeAuth]);

  // The closures read refs. `epoch` still belongs in the dependency list:
  // a new manager or bus must produce a new function so hooks subscribe again.
  /* eslint-disable react-hooks/exhaustive-deps */
  const subscribe = useCallback<RealtimeApi["subscribe"]>(
    (types, handler) => {
      const manager = managerRef.current;
      if (leaderRef.current && manager) return manager.subscribe(types, handler);
      const entry = { types: [...types], handler };
      followersRef.current.add(entry);
      return () => {
        followersRef.current.delete(entry);
      };
    },
    [epoch]
  );

  const publishLocalMutation = useCallback((mutation: LocalMutation) => {
    busRef.current?.publishLocalMutation(mutation);
  }, [epoch]);

  const subscribeLocalMutation = useCallback((handler: (mutation: LocalMutation) => void) => {
    const bus = busRef.current;
    if (!bus) return () => {};
    return bus.subscribe(handler);
  }, [epoch]);
  /* eslint-enable react-hooks/exhaustive-deps */

  const value = useMemo<RealtimeApi>(
    () => ({
      status: activeAuth ? status : "offline",
      subscribe,
      publishLocalMutation,
      subscribeLocalMutation
    }),
    [activeAuth, status, subscribe, publishLocalMutation, subscribeLocalMutation]
  );

  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>;
}

export function useRealtime(): RealtimeApi {
  return useContext(RealtimeContext);
}

export function useRealtimeStatus(): RealtimeConnectionState {
  return useRealtime().status;
}

export function useRealtimeSubscription(types: string[], handler: (batch: RealtimeChangeBatch) => void): void {
  const { subscribe } = useRealtime();
  const handlerRef = useRef(handler);
  handlerRef.current = handler;
  const typesKey = types.join("\0");

  useEffect(() => {
    const selected = typesKey.length === 0 ? [] : typesKey.split("\0");
    return subscribe(selected, (batch) => {
      handlerRef.current(batch);
    });
  }, [subscribe, typesKey]);
}
