/**
 * Cross-tab mailbox mutations and a single realtime leader.
 * Channel names carry a hash, never the account id or api url.
 */

import type { RealtimeConnectionState } from "../jmap/realtimeManager";

const DANGEROUS_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const FNV_OFFSET = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;
const FNV_MASK = 0xffffffffffffffffn;

export interface LocalMutation {
  kind: "email" | "mailbox";
  action: string;
  mailboxId?: string;
  emailId?: string;
}

export type RealtimePushSource = "ws" | "sse" | "poll" | "wake";

export interface StateChangeBatch {
  dirtyTypes: string[];
  states: Record<string, string>;
  source: RealtimePushSource;
}

const PUSH_SOURCES = new Set<RealtimePushSource>(["ws", "sse", "poll", "wake"]);
const CONNECTION_STATES = new Set<RealtimeConnectionState>([
  "connecting",
  "connected",
  "fallback-sse",
  "polling",
  "reconnecting",
  "offline"
]);

export function accountChannelKey(apiUrl: string, accountId: string): string {
  const bytes = new TextEncoder().encode(`${apiUrl}\0${accountId}`);
  let hash = FNV_OFFSET;
  for (const byte of bytes) {
    hash ^= BigInt(byte);
    hash = (hash * FNV_PRIME) & FNV_MASK;
  }
  return hash.toString(16).padStart(16, "0");
}

function randomTabId(): string {
  const cryptoRef = globalThis.crypto;
  if (cryptoRef && typeof cryptoRef.randomUUID === "function") return cryptoRef.randomUUID();
  return `tab-${Math.random().toString(16).slice(2)}`;
}

function hasDangerousKey(value: object): boolean {
  return Object.keys(value).some((key) => DANGEROUS_KEYS.has(key));
}

function readMutation(value: unknown): LocalMutation | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  if (hasDangerousKey(value)) return null;
  const record = value as Record<string, unknown>;
  if (record.kind !== "email" && record.kind !== "mailbox") return null;
  if (typeof record.action !== "string" || record.action.length === 0) return null;
  const mutation: LocalMutation = { kind: record.kind, action: record.action };
  if (record.mailboxId !== undefined) {
    if (typeof record.mailboxId !== "string") return null;
    mutation.mailboxId = record.mailboxId;
  }
  if (record.emailId !== undefined) {
    if (typeof record.emailId !== "string") return null;
    mutation.emailId = record.emailId;
  }
  return mutation;
}

function readStates(value: unknown): Record<string, string> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  if (hasDangerousKey(value)) return null;
  const states: Record<string, string> = {};
  for (const [key, state] of Object.entries(value)) {
    if (DANGEROUS_KEYS.has(key) || typeof state !== "string") return null;
    states[key] = state;
  }
  return states;
}

function readStateChange(value: unknown): StateChangeBatch | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  if (hasDangerousKey(value)) return null;
  const record = value as Record<string, unknown>;
  if (!Array.isArray(record.dirtyTypes) || record.dirtyTypes.some((typeName) => typeof typeName !== "string")) {
    return null;
  }
  if (typeof record.source !== "string" || !PUSH_SOURCES.has(record.source as RealtimePushSource)) return null;
  const states = readStates(record.states);
  if (!states) return null;
  return {
    dirtyTypes: [...record.dirtyTypes],
    states,
    source: record.source as RealtimePushSource
  };
}

function readStatus(value: unknown): RealtimeConnectionState | null {
  return typeof value === "string" && CONNECTION_STATES.has(value as RealtimeConnectionState)
    ? (value as RealtimeConnectionState)
    : null;
}

function openChannel(name: string): BroadcastChannel | null {
  if (typeof BroadcastChannel === "undefined") return null;
  try {
    return new BroadcastChannel(name);
  } catch {
    return null;
  }
}

export class CrossTabBus {
  readonly tabId: string;
  private readonly accountKey: string;
  private channel: BroadcastChannel | null;
  private readonly handlers = new Set<(mutation: LocalMutation) => void>();
  private readonly stateHandlers = new Set<(batch: StateChangeBatch) => void>();
  private readonly statusHandlers = new Set<(status: RealtimeConnectionState) => void>();

  constructor(accountKey: string) {
    this.accountKey = accountKey;
    this.tabId = randomTabId();
    this.channel = openChannel(`duckwebmail:rt:${accountKey}`);
    if (this.channel) this.channel.onmessage = (event: MessageEvent<unknown>) => this.onMessage(event.data);
  }

  publishLocalMutation(mutation: LocalMutation): void {
    const safe = readMutation(mutation);
    if (!safe || !this.channel) return;
    this.channel.postMessage({
      accountKey: this.accountKey,
      tabId: this.tabId,
      kind: "mutation",
      mutation: safe
    });
  }

  subscribe(handler: (mutation: LocalMutation) => void): () => void {
    this.handlers.add(handler);
    return () => {
      this.handlers.delete(handler);
    };
  }

  publishStateChangeBatch(batch: StateChangeBatch): void {
    const safe = readStateChange(batch);
    if (!safe || !this.channel) return;
    this.channel.postMessage({
      accountKey: this.accountKey,
      tabId: this.tabId,
      kind: "state-change",
      dirtyTypes: safe.dirtyTypes,
      states: safe.states,
      source: safe.source
    });
  }

  subscribeStateChange(handler: (batch: StateChangeBatch) => void): () => void {
    this.stateHandlers.add(handler);
    return () => {
      this.stateHandlers.delete(handler);
    };
  }

  publishStatus(status: RealtimeConnectionState): void {
    const safe = readStatus(status);
    if (!safe || !this.channel) return;
    this.channel.postMessage({
      accountKey: this.accountKey,
      tabId: this.tabId,
      kind: "status",
      status: safe
    });
  }

  subscribeStatus(handler: (status: RealtimeConnectionState) => void): () => void {
    this.statusHandlers.add(handler);
    return () => {
      this.statusHandlers.delete(handler);
    };
  }

  close(): void {
    this.channel?.close();
    this.channel = null;
    this.handlers.clear();
    this.stateHandlers.clear();
    this.statusHandlers.clear();
  }

  private onMessage(data: unknown): void {
    if (!data || typeof data !== "object" || Array.isArray(data)) return;
    if (hasDangerousKey(data)) return;
    const record = data as Record<string, unknown>;
    if (record.accountKey !== this.accountKey) return;
    if (typeof record.tabId !== "string" || record.tabId === this.tabId) return;
    if (record.kind === "state-change") {
      const batch = readStateChange(record);
      if (!batch) return;
      this.dispatch(this.stateHandlers, batch);
      return;
    }
    if (record.kind === "status") {
      const status = readStatus(record.status);
      if (!status) return;
      this.dispatch(this.statusHandlers, status);
      return;
    }
    if (record.kind !== "mutation") return;
    const mutation = readMutation(record.mutation);
    if (!mutation) return;
    this.dispatch(this.handlers, mutation);
  }

  private dispatch<T>(handlers: Set<(value: T) => void>, value: T): void {
    for (const handler of [...handlers]) {
      try {
        handler(value);
      } catch {
        // One listener must not block the others.
      }
    }
  }
}

export function acquireRealtimeLeadership(
  accountKey: string,
  onLeaderChange: (isLeader: boolean) => void
): () => void {
  const locks = globalThis.navigator?.locks;
  if (!locks || typeof locks.request !== "function") {
    onLeaderChange(true);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      onLeaderChange(false);
    };
  }

  const abort = new AbortController();
  let leader = false;
  let settled = false;
  let released = false;
  let viaFallback = false;
  const finish = (isLeader: boolean) => {
    if (isLeader) {
      if (leader || settled) return;
      leader = true;
      onLeaderChange(true);
      return;
    }
    if (settled) return;
    settled = true;
    if (leader) onLeaderChange(false);
  };
  const fallbackToLeader = () => {
    if (released || abort.signal.aborted || leader || settled) return;
    viaFallback = true;
    leader = true;
    settled = true;
    onLeaderChange(true);
  };

  try {
    void Promise.resolve(
      locks.request(`duckwebmail:rt-leader:${accountKey}`, { signal: abort.signal }, async () => {
        if (abort.signal.aborted) return;
        finish(true);
        await new Promise<void>((resolve) => {
          if (abort.signal.aborted) {
            resolve();
            return;
          }
          abort.signal.addEventListener("abort", () => resolve(), { once: true });
        });
        finish(false);
      })
    ).catch(() => {
      fallbackToLeader();
    });
  } catch {
    fallbackToLeader();
  }

  return () => {
    if (released) return;
    released = true;
    abort.abort();
    if (!viaFallback) return;
    viaFallback = false;
    if (!leader) return;
    leader = false;
    onLeaderChange(false);
  };
}
