/**
 * JMAP over WebSocket push client (RFC 8887).
 *
 * Connects to Stalwart's WebSocket endpoint and subscribes to StateChange
 * notifications for Email and Mailbox types.
 */

import { applyWsAuthCookie, expireWsAuthCookie } from "./webSocketAuth";

export const MAX_FRAME_BYTES = 262_144;
const RECONNECT_BASE_MS = 1_000;
const RECONNECT_MAX_MS = 30_000;
const DANGEROUS_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export interface StateChange {
  "@type": "StateChange";
  changed: Record<string, Record<string, string>>;
  pushState?: string;
}

export interface JmapPushMetrics {
  stateChangesReceived: number;
  refreshesTriggered: number;
  lastChangeAt: number | null;
  connectionOpenedAt: number | null;
}

export type StateChangeCallback = (change: StateChange) => void;

export interface JmapPushClientOptions {
  /** Normalized webSocketUrl path from session (e.g. /jmap/ws/) */
  webSocketUrl: string;
  /** Basic auth header value (e.g. "Basic xyz...") */
  authHeader: string;
  /** Data types to subscribe to */
  dataTypes?: string[];
  /** Called when a StateChange is received */
  onStateChange?: StateChangeCallback;
  /** Called when the connection opens */
  onOpen?: () => void;
  /** Called when the connection closes */
  onClose?: (event: CloseEvent) => void;
  /** Called on error */
  onError?: (error: Event) => void;
  /** Called with the number of failed handshakes in a row */
  onConnectionFailure?: (consecutiveFailures: number) => void;
  /** Milliseconds between Core/echo heartbeats. Default 45000. */
  heartbeatIntervalMs?: number;
  /** Milliseconds to wait for a Core/echo response. Default 10000. */
  heartbeatTimeoutMs?: number;
  /** Dev-mode logging */
  debug?: boolean;
}

function log(debug: boolean | undefined, ...args: unknown[]) {
  if (debug) {
    console.log("[JmapPush]", ...args);
  }
}

export function frameByteLength(data: unknown): number | null {
  if (typeof data === "string") return new TextEncoder().encode(data).length;
  if (data instanceof ArrayBuffer) return data.byteLength;
  if (ArrayBuffer.isView(data)) return data.byteLength;
  if (typeof Blob !== "undefined" && data instanceof Blob) return data.size;
  return null;
}

export function reconnectBackoffMs(attempt: number, randomUnit = Math.random()): number {
  const exponent = Math.min(Math.max(0, attempt), 20);
  const raw = RECONNECT_BASE_MS * 2 ** exponent;
  const capped = Math.min(RECONNECT_MAX_MS, raw);
  const unit = Math.min(1, Math.max(0, randomUnit));
  return Math.round(capped * (0.7 + unit * 0.3));
}

function hasDangerousKey(value: object): boolean {
  for (const key of Object.keys(value)) {
    if (DANGEROUS_KEYS.has(key) || !Object.prototype.hasOwnProperty.call(value, key)) {
      return true;
    }
  }
  return false;
}

export function isStateChange(data: unknown): data is StateChange {
  if (!data || typeof data !== "object" || Array.isArray(data)) return false;
  const record = data as Record<string, unknown>;
  if (record["@type"] !== "StateChange") return false;
  const changed = record.changed;
  if (!changed || typeof changed !== "object" || Array.isArray(changed)) return false;
  if (hasDangerousKey(changed)) return false;
  for (const accountId of Object.keys(changed)) {
    const accountMap = (changed as Record<string, unknown>)[accountId];
    if (!accountMap || typeof accountMap !== "object" || Array.isArray(accountMap)) return false;
    if (hasDangerousKey(accountMap)) return false;
    for (const typeName of Object.keys(accountMap)) {
      if (typeof (accountMap as Record<string, unknown>)[typeName] !== "string") return false;
    }
  }
  return true;
}

export function sanitizeStateChange(data: StateChange): StateChange {
  const changed: Record<string, Record<string, string>> = Object.create(null);
  for (const accountId of Object.keys(data.changed)) {
    if (DANGEROUS_KEYS.has(accountId)) continue;
    const source = data.changed[accountId];
    const accountMap: Record<string, string> = Object.create(null);
    if (source && typeof source === "object") {
      for (const typeName of Object.keys(source)) {
        if (DANGEROUS_KEYS.has(typeName)) continue;
        const value = source[typeName];
        if (typeof value === "string") accountMap[typeName] = value;
      }
    }
    changed[accountId] = accountMap;
  }
  const copy: StateChange = { "@type": "StateChange", changed };
  if (typeof data.pushState === "string") copy.pushState = data.pushState;
  return copy;
}

function buildWsUrl(path: string): string {
  // Browsers cannot set Authorization on a WebSocket handshake.
  // applyWsAuthCookie stores Basic_<token> for /jmap, and the proxy turns
  // that cookie into the Authorization header. The URL stays free of the secret.
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  const host = window.location.host;
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const queryAt = normalizedPath.indexOf("?");
  const pathOnly = queryAt === -1 ? normalizedPath : normalizedPath.slice(0, queryAt);
  return `${protocol}//${host}${pathOnly}`;
}

export class JmapPushClient {
  private ws: WebSocket | null = null;
  private options: JmapPushClientOptions;
  private closed = false;
  private reconnectTimeoutId: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;
  private consecutiveFailures = 0;
  private attemptOpened = false;
  private attemptFailed = false;
  private heartbeatTimedOut = false;
  private holdFailureCount = false;
  private lastPushState: string | undefined;
  private heartbeatTimer: ReturnType<typeof window.setInterval> | null = null;
  private heartbeatTimeout: ReturnType<typeof setTimeout> | null = null;
  private echoSeq = 0;
  private pendingEchoId: string | null = null;

  public metrics: JmapPushMetrics = {
    stateChangesReceived: 0,
    refreshesTriggered: 0,
    lastChangeAt: null,
    connectionOpenedAt: null
  };

  constructor(options: JmapPushClientOptions) {
    this.options = {
      dataTypes: ["Email", "Mailbox"],
      ...options
    };
  }

  connect(): void {
    if (this.closed) {
      log(this.options.debug, "Client is closed, not connecting");
      return;
    }

    if (this.ws) {
      log(this.options.debug, "Already connected or connecting");
      return;
    }

    this.attemptOpened = false;
    this.attemptFailed = false;
    this.heartbeatTimedOut = false;
    applyWsAuthCookie(this.options.authHeader);
    const wsUrl = buildWsUrl(this.options.webSocketUrl);
    log(this.options.debug, "Connecting to", wsUrl);

    try {
      this.ws = new WebSocket(wsUrl, ["jmap"]);
    } catch {
      log(this.options.debug, "Failed to create WebSocket");
      this.noteFailure();
      this.scheduleReconnect();
      return;
    }

    this.ws.onopen = () => {
      expireWsAuthCookie();
      this.attemptOpened = true;
      if (!this.holdFailureCount) this.consecutiveFailures = 0;
      this.holdFailureCount = false;
      this.reconnectAttempt = 0;
      this.metrics.connectionOpenedAt = Date.now();
      this.sendPushEnable();
      this.startHeartbeat();
      this.options.onOpen?.();
    };

    this.ws.onmessage = (event) => {
      this.handleMessage(event.data);
    };

    this.ws.onclose = (event) => {
      log(this.options.debug, "WebSocket closed:", event.code);
      const heartbeatTimedOut = this.heartbeatTimedOut;
      this.heartbeatTimedOut = false;
      this.stopHeartbeat();
      this.ws = null;
      if (!this.attemptOpened || heartbeatTimedOut) this.noteFailure();
      this.options.onClose?.(event);
      if (!this.closed) this.scheduleReconnect();
    };

    this.ws.onerror = (event) => {
      log(this.options.debug, "WebSocket error");
      this.noteFailure();
      this.options.onError?.(event);
    };
  }

  reconnectNow(): void {
    if (this.closed) return;
    if (this.reconnectTimeoutId) {
      clearTimeout(this.reconnectTimeoutId);
      this.reconnectTimeoutId = null;
    }
    this.reconnectAttempt = 0;
    if (
      this.ws &&
      (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }
    this.ws = null;
    this.connect();
  }

  private noteFailure(): void {
    if (this.attemptFailed || this.closed) return;
    this.attemptFailed = true;
    this.consecutiveFailures += 1;
    this.options.onConnectionFailure?.(this.consecutiveFailures);
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    const interval = this.options.heartbeatIntervalMs ?? 45_000;
    this.heartbeatTimer = window.setInterval(() => this.sendEcho(), interval);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.heartbeatTimeout) {
      clearTimeout(this.heartbeatTimeout);
      this.heartbeatTimeout = null;
    }
    this.pendingEchoId = null;
  }

  private sendEcho(): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.echoSeq += 1;
    const id = `echo-${this.echoSeq}`;
    this.pendingEchoId = id;
    const request = {
      "@type": "Request",
      id,
      using: ["urn:ietf:params:jmap:core"],
      methodCalls: [["Core/echo", { ping: id }, "e0"]]
    };
    this.ws.send(JSON.stringify(request));
    const timeoutMs = this.options.heartbeatTimeoutMs ?? 10_000;
    if (this.heartbeatTimeout) clearTimeout(this.heartbeatTimeout);
    this.heartbeatTimeout = setTimeout(() => {
      this.heartbeatTimeout = null;
      log(this.options.debug, "Core/echo timed out");
      this.heartbeatTimedOut = true;
      this.holdFailureCount = true;
      this.ws?.close(4000, "heartbeat timeout");
    }, timeoutMs);
  }

  private sendPushEnable(): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;

    const enableMsg: Record<string, unknown> = {
      "@type": "WebSocketPushEnable",
      dataTypes: this.options.dataTypes
    };
    if (this.lastPushState !== undefined) {
      enableMsg.pushState = this.lastPushState;
    }

    log(this.options.debug, "Sending WebSocketPushEnable");
    this.ws.send(JSON.stringify(enableMsg));
  }

  private handleMessage(data: unknown): void {
    const size = frameByteLength(data);
    if (size !== null && size > MAX_FRAME_BYTES) {
      console.warn(`[JmapPush] ignoring frame larger than ${MAX_FRAME_BYTES} bytes`);
      this.ws?.close(1009, "frame too large");
      return;
    }

    if (typeof data !== "string") {
      log(this.options.debug, "Received non-string message, ignoring");
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(data);
    } catch {
      log(this.options.debug, "Failed to parse message as JSON");
      return;
    }

    if (this.acceptEchoResponse(parsed)) return;
    if (!isStateChange(parsed)) return;

    const change = sanitizeStateChange(parsed);
    if (change.pushState !== undefined) this.lastPushState = change.pushState;
    this.metrics.stateChangesReceived += 1;
    this.metrics.lastChangeAt = Date.now();
    log(this.options.debug, "StateChange received");
    this.options.onStateChange?.(change);
  }

  private acceptEchoResponse(data: unknown): boolean {
    if (!data || typeof data !== "object" || Array.isArray(data)) return false;
    const record = data as Record<string, unknown>;
    if (record["@type"] !== "Response") return false;
    if (typeof record.id === "string" && record.id === this.pendingEchoId) {
      if (this.heartbeatTimeout) {
        clearTimeout(this.heartbeatTimeout);
        this.heartbeatTimeout = null;
      }
      this.pendingEchoId = null;
      this.consecutiveFailures = 0;
      this.holdFailureCount = false;
    }
    return true;
  }

  private scheduleReconnect(): void {
    if (this.closed || this.reconnectTimeoutId) return;
    const delay = reconnectBackoffMs(this.reconnectAttempt);
    this.reconnectAttempt += 1;
    log(this.options.debug, "Scheduling reconnect", delay);
    this.reconnectTimeoutId = setTimeout(() => {
      this.reconnectTimeoutId = null;
      this.connect();
    }, delay);
  }

  /** Increment refresh counter (called by consumer when it refreshes data) */
  recordRefresh(): void {
    this.metrics.refreshesTriggered += 1;
  }

  /** Send a JMAP request over the WebSocket (for future use) */
  sendRequest(request: unknown): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      throw new Error("WebSocket is not connected");
    }
    this.ws.send(JSON.stringify(request));
  }

  /** Check if the WebSocket is currently connected */
  isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  /** Gracefully close the WebSocket connection */
  close(): void {
    log(this.options.debug, "Closing WebSocket client");
    this.closed = true;
    this.stopHeartbeat();

    if (this.reconnectTimeoutId) {
      clearTimeout(this.reconnectTimeoutId);
      this.reconnectTimeoutId = null;
    }

    if (this.ws) {
      if (this.ws.readyState === WebSocket.OPEN) {
        try {
          this.ws.send(JSON.stringify({ "@type": "WebSocketPushDisable" }));
        } catch {
          // Ignore errors when sending disable
        }
      }
      this.ws.close(1000, "Client closed");
      this.ws = null;
    }

    expireWsAuthCookie();
  }
}

/**
 * Helper to check if a StateChange affects a specific data type.
 */
export function stateChangeAffects(change: StateChange, dataType: string): boolean {
  for (const accountChanges of Object.values(change.changed)) {
    if (accountChanges && Object.prototype.hasOwnProperty.call(accountChanges, dataType)) {
      return true;
    }
  }
  return false;
}

/**
 * Helper to check if a StateChange affects a specific account + data type.
 *
 * Some servers may include changes for multiple accounts in a single websocket session,
 * so consumers should filter by the account they are currently displaying.
 */
export function stateChangeAffectsAccount(change: StateChange, accountId: string, dataType: string): boolean {
  if (!Object.prototype.hasOwnProperty.call(change.changed, accountId)) return false;
  const accountChanges = change.changed[accountId];
  if (!accountChanges || typeof accountChanges !== "object") return false;
  return Object.prototype.hasOwnProperty.call(accountChanges, dataType);
}
