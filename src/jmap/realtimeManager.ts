/**
 * One realtime session: WebSocket, then event source, then visibility-aware polling.
 */

import { JmapEventSourceClient } from "./eventSourcePush";
import type { JmapSession } from "./normalizeSession";
import { isSelfEcho } from "./stateTracker";
import { JmapPushClient, type StateChange } from "./webSocketPush";

export type RealtimeConnectionState =
  | "connecting"
  | "connected"
  | "fallback-sse"
  | "polling"
  | "reconnecting"
  | "offline";

export interface RealtimeChangeBatch {
  accountId: string;
  dirtyTypes: Set<string>;
  states: Record<string, string>;
  source: "ws" | "sse" | "poll" | "wake";
}

export type RealtimeBatchHandler = (batch: RealtimeChangeBatch) => void | Promise<void>;

export interface JmapRealtimeManagerOptions {
  apiUrl: string;
  accountId: string;
  authHeader: string;
  session: JmapSession;
  coalesceMs?: number;
  wsFailureThreshold?: number;
  wsProbeIntervalMs?: number;
  pollVisibleMs?: number;
  pollHiddenMs?: number;
  onStateChange?: RealtimeBatchHandler;
  onStatusChange?: (status: RealtimeConnectionState) => void;
  debug?: boolean;
}

const REALTIME_TYPES = [
  "Email",
  "Mailbox",
  "Quota",
  "EmailSubmission",
  "CalendarEvent",
  "ContactCard",
  "SieveScript"
] as const;

const TYPE_CAPABILITY: Record<(typeof REALTIME_TYPES)[number], string> = {
  Email: "urn:ietf:params:jmap:mail",
  Mailbox: "urn:ietf:params:jmap:mail",
  Quota: "urn:ietf:params:jmap:quota",
  EmailSubmission: "urn:ietf:params:jmap:submission",
  CalendarEvent: "urn:ietf:params:jmap:calendars",
  ContactCard: "urn:ietf:params:jmap:contacts",
  SieveScript: "urn:ietf:params:jmap:sieve"
};

const DANGEROUS_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export function selectRealtimeDataTypes(session: JmapSession, accountId: string): string[] {
  const sessionCaps = session.capabilities ?? {};
  const accountCaps = session.accounts?.[accountId]?.accountCapabilities ?? {};
  const selected: string[] = [];
  for (const typeName of REALTIME_TYPES) {
    if (typeName === "Email" || typeName === "Mailbox") {
      selected.push(typeName);
      continue;
    }
    const capability = TYPE_CAPABILITY[typeName];
    const sessionHas = Object.prototype.hasOwnProperty.call(sessionCaps, capability);
    const accountHas = Object.prototype.hasOwnProperty.call(accountCaps, capability);
    if (sessionHas && accountHas) selected.push(typeName);
  }
  return selected;
}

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

interface Subscriber {
  types: string[];
  handler: RealtimeBatchHandler;
}

export class JmapRealtimeManager {
  private readonly apiUrl: string;
  private readonly accountId: string;
  private readonly authHeader: string;
  private readonly session: JmapSession;
  private readonly coalesceMs: number;
  private readonly wsFailureThreshold: number;
  private readonly wsProbeIntervalMs: number;
  private readonly pollVisibleMs: number;
  private readonly pollHiddenMs: number;
  private readonly onStateChange?: RealtimeBatchHandler;
  private readonly onStatusChange?: (status: RealtimeConnectionState) => void;
  private readonly debug: boolean;
  private readonly dataTypes: string[];

  private status: RealtimeConnectionState = "offline";
  private transportMode: "idle" | "ws" | "sse" | "poll" = "idle";
  private stopped = true;
  private networkOffline = false;
  private listening = false;
  private ws: JmapPushClient | null = null;
  private probe: JmapPushClient | null = null;
  private sse: JmapEventSourceClient | null = null;
  private probeTimer: ReturnType<typeof window.setInterval> | null = null;
  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private coalesceTimer: ReturnType<typeof setTimeout> | null = null;
  private dirtyTypes = new Set<string>();
  private latestStates: Record<string, string> = Object.create(null) as Record<string, string>;
  private batchSource: RealtimeChangeBatch["source"] = "ws";
  private inFlight = false;
  private pendingRerun = false;
  private subscribers: Subscriber[] = [];

  constructor(options: JmapRealtimeManagerOptions) {
    this.apiUrl = options.apiUrl;
    this.accountId = options.accountId;
    this.authHeader = options.authHeader;
    this.session = options.session;
    this.coalesceMs = options.coalesceMs ?? 300;
    this.wsFailureThreshold = options.wsFailureThreshold ?? 3;
    this.wsProbeIntervalMs = options.wsProbeIntervalMs ?? 300_000;
    this.pollVisibleMs = options.pollVisibleMs ?? 15_000;
    this.pollHiddenMs = options.pollHiddenMs ?? 60_000;
    this.onStateChange = options.onStateChange;
    this.onStatusChange = options.onStatusChange;
    this.debug = options.debug ?? false;
    this.dataTypes = selectRealtimeDataTypes(options.session, options.accountId);
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.attachListeners();
    if (this.session.webSocketUrl) this.startWs();
    else if (this.session.eventSourceUrl) this.startSse(false);
    else this.startPolling();
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    this.detachListeners();
    this.closeWs();
    this.closeSse();
    this.abandonProbe();
    if (this.pollTimer) clearTimeout(this.pollTimer);
    this.pollTimer = null;
    if (this.coalesceTimer) clearTimeout(this.coalesceTimer);
    this.coalesceTimer = null;
    this.dirtyTypes = new Set();
    this.latestStates = Object.create(null) as Record<string, string>;
    this.pendingRerun = false;
    this.inFlight = false;
    this.transportMode = "idle";
    this.networkOffline = false;
    this.setStatus("offline");
  }

  reconnectNow(): void {
    if (this.stopped) return;
    if (this.transportMode === "ws") this.ws?.reconnectNow();
    else if (this.transportMode === "sse") this.sse?.reconnectNow();
    else if (this.transportMode === "poll") this.schedulePoll();
  }

  getStatus(): RealtimeConnectionState {
    return this.status;
  }

  subscribe(types: string[], handler: RealtimeBatchHandler): () => void {
    const entry = { types: [...types], handler };
    this.subscribers.push(entry);
    return () => {
      const index = this.subscribers.indexOf(entry);
      if (index >= 0) this.subscribers.splice(index, 1);
    };
  }

  private startWs(): void {
    this.transportMode = "ws";
    this.closeSse();
    this.abandonProbe();
    this.closeWs();
    const client = this.createPushClient();
    this.ws = client;
    this.setStatus("connecting");
    client.connect();
  }

  private startSse(probeWs: boolean): void {
    this.transportMode = "sse";
    this.closeWs();
    this.closeSse();
    const eventSourceUrl = this.session.eventSourceUrl;
    if (!eventSourceUrl) {
      this.startPolling();
      return;
    }
    const client = new JmapEventSourceClient({
      eventSourceUrl,
      authHeader: this.authHeader,
      dataTypes: this.dataTypes,
      debug: this.debug,
      onStateChange: (change) => {
        if (this.sse !== client || this.stopped) return;
        this.ingest(change, "sse");
      },
      onOpen: () => {
        if (this.sse === client) this.setStatus("fallback-sse");
      },
      onConnectionFailure: (failures) => {
        if (this.sse !== client || this.stopped) return;
        if (failures >= this.wsFailureThreshold) this.startPolling();
        else this.setStatus("reconnecting");
      }
    });
    this.sse = client;
    this.setStatus("fallback-sse");
    client.connect();
    if (probeWs && this.session.webSocketUrl) this.scheduleProbe();
  }

  private startPolling(): void {
    this.transportMode = "poll";
    this.closeWs();
    this.closeSse();
    this.abandonProbe();
    this.setStatus("polling");
    this.schedulePoll();
  }

  private createPushClient(): JmapPushClient {
    const webSocketUrl = this.session.webSocketUrl ?? "";
    const client = new JmapPushClient({
      webSocketUrl,
      authHeader: this.authHeader,
      dataTypes: this.dataTypes,
      debug: this.debug,
      onStateChange: (change) => {
        if (this.stopped) return;
        if (this.ws !== client && this.probe !== client) return;
        if (this.probe === client && this.transportMode !== "ws") return;
        this.ingest(change, "ws");
      },
      onOpen: () => {
        if (this.probe === client) {
          this.promoteProbe(client);
          return;
        }
        if (this.ws === client) this.setStatus("connected");
      },
      onClose: () => {
        if (this.stopped) return;
        if (this.ws === client && this.transportMode === "ws") this.setStatus("reconnecting");
      },
      onConnectionFailure: (failures) => {
        if (this.probe === client) {
          client.close();
          if (this.probe === client) this.probe = null;
          return;
        }
        if (this.ws !== client || this.transportMode !== "ws" || this.stopped) return;
        if (failures >= this.wsFailureThreshold) {
          if (this.session.eventSourceUrl) this.startSse(true);
          else this.startPolling();
          return;
        }
        this.setStatus("reconnecting");
      }
    });
    return client;
  }

  private promoteProbe(client: JmapPushClient): void {
    this.transportMode = "ws";
    this.probe = null;
    this.closeWs();
    this.ws = client;
    this.clearProbeTimer();
    this.closeSse();
    this.setStatus("connected");
  }

  private scheduleProbe(): void {
    this.clearProbeTimer();
    this.probeTimer = window.setInterval(() => {
      if (this.stopped || this.transportMode !== "sse" || this.probe || !this.session.webSocketUrl) return;
      const client = this.createPushClient();
      this.probe = client;
      client.connect();
    }, this.wsProbeIntervalMs);
  }

  private schedulePoll(): void {
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.stopped || this.transportMode !== "poll") return;
    const hidden = typeof document !== "undefined" && document.hidden;
    const delay = hidden ? this.pollHiddenMs : this.pollVisibleMs;
    this.pollTimer = setTimeout(() => {
      this.pollTimer = null;
      if (this.stopped || this.transportMode !== "poll") return;
      this.emitSynthetic("poll");
      this.schedulePoll();
    }, delay);
  }

  private emitSynthetic(source: "poll" | "wake"): void {
    const types = new Set<string>();
    for (const subscriber of this.subscribers) {
      for (const typeName of subscriber.types) types.add(typeName);
    }
    if (types.size === 0) return;
    for (const typeName of types) this.remember(typeName, undefined, source);
  }

  private ingest(change: StateChange, source: "ws" | "sse"): void {
    if (this.stopped) return;
    const changed = change.changed;
    if (!changed || typeof changed !== "object" || Array.isArray(changed)) return;
    if (!Object.prototype.hasOwnProperty.call(changed, this.accountId)) return;
    const accountChanges = changed[this.accountId];
    if (!accountChanges || typeof accountChanges !== "object" || Array.isArray(accountChanges)) return;
    if (DANGEROUS_KEYS.has(this.accountId)) return;
    for (const typeName of Object.keys(accountChanges)) {
      if (DANGEROUS_KEYS.has(typeName)) continue;
      const state = accountChanges[typeName];
      if (typeof state !== "string") continue;
      if (isSelfEcho(this.apiUrl, this.accountId, typeName, state)) continue;
      this.remember(typeName, state, source);
    }
  }

  private remember(
    typeName: string,
    state: string | undefined,
    source: RealtimeChangeBatch["source"]
  ): void {
    if (this.stopped || DANGEROUS_KEYS.has(typeName)) return;
    if (this.dirtyTypes.size === 0) this.batchSource = source;
    this.dirtyTypes.add(typeName);
    if (typeof state === "string") this.latestStates[typeName] = state;
    this.scheduleFlush();
  }

  private scheduleFlush(): void {
    if (this.stopped) return;
    if (this.inFlight) {
      this.pendingRerun = true;
      return;
    }
    if (this.coalesceMs <= 0) {
      void this.flush();
      return;
    }
    if (this.coalesceTimer) return;
    this.coalesceTimer = setTimeout(() => {
      this.coalesceTimer = null;
      void this.flush();
    }, this.coalesceMs);
  }

  private async flush(): Promise<void> {
    if (this.stopped || this.inFlight || this.dirtyTypes.size === 0) return;
    const batch = this.takeBatch();
    this.inFlight = true;
    try {
      const deliveries: Array<Promise<void>> = [];
      const call = (fn: () => void | Promise<void>) => {
        try {
          deliveries.push(Promise.resolve(fn()));
        } catch {
          deliveries.push(Promise.resolve());
        }
      };
      if (this.onStateChange) call(() => this.onStateChange?.(batch));
      for (const subscriber of [...this.subscribers]) {
        const filtered = filterBatch(batch, subscriber.types);
        if (!filtered) continue;
        call(() => subscriber.handler(filtered));
      }
      await Promise.allSettled(deliveries);
    } finally {
      this.inFlight = false;
      if (!this.stopped && this.pendingRerun) {
        this.pendingRerun = false;
        this.scheduleFlush();
      }
    }
  }

  private takeBatch(): RealtimeChangeBatch {
    const dirtyTypes = new Set(this.dirtyTypes);
    const states: Record<string, string> = {};
    for (const typeName of dirtyTypes) {
      const state = this.latestStates[typeName];
      if (typeof state === "string") states[typeName] = state;
    }
    this.dirtyTypes = new Set();
    this.latestStates = Object.create(null) as Record<string, string>;
    return { accountId: this.accountId, dirtyTypes, states, source: this.batchSource };
  }

  private restoreStatus(): void {
    if (this.stopped || this.networkOffline) return;
    if (this.transportMode === "poll") this.setStatus("polling");
    else if (this.transportMode === "sse") this.setStatus(this.sse?.isConnected() ? "fallback-sse" : "reconnecting");
    else if (this.ws?.isConnected()) this.setStatus("connected");
    else if (this.transportMode === "ws") this.setStatus("reconnecting");
  }

  private setStatus(status: RealtimeConnectionState): void {
    if (this.networkOffline && status !== "offline") return;
    if (this.status === status) return;
    this.status = status;
    if (this.debug) console.log(`[JmapRealtime] ${status}`);
    this.onStatusChange?.(status);
  }

  private closeWs(): void {
    const client = this.ws;
    this.ws = null;
    client?.close();
  }

  private closeSse(): void {
    const client = this.sse;
    this.sse = null;
    client?.close();
  }

  private clearProbeTimer(): void {
    if (this.probeTimer) {
      window.clearInterval(this.probeTimer);
      this.probeTimer = null;
    }
  }

  private abandonProbe(): void {
    this.clearProbeTimer();
    const client = this.probe;
    this.probe = null;
    client?.close();
  }

  private attachListeners(): void {
    if (this.listening) return;
    this.listening = true;
    if (typeof window !== "undefined") {
      window.addEventListener("online", this.handleOnline);
      window.addEventListener("offline", this.handleOffline);
    }
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", this.handleVisibility);
    }
  }

  private detachListeners(): void {
    if (!this.listening) return;
    this.listening = false;
    if (typeof window !== "undefined") {
      window.removeEventListener("online", this.handleOnline);
      window.removeEventListener("offline", this.handleOffline);
    }
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", this.handleVisibility);
    }
  }

  private readonly handleOffline = (): void => {
    if (this.stopped) return;
    this.networkOffline = true;
    this.setStatus("offline");
  };

  private readonly handleOnline = (): void => {
    if (this.stopped) return;
    this.networkOffline = false;
    this.reconnectNow();
    this.emitSynthetic("wake");
    this.restoreStatus();
  };

  private readonly handleVisibility = (): void => {
    if (this.stopped || typeof document === "undefined") return;
    if (this.transportMode === "poll") this.schedulePoll();
    if (document.hidden) return;
    this.reconnectNow();
    this.emitSynthetic("wake");
    this.restoreStatus();
  };
}
