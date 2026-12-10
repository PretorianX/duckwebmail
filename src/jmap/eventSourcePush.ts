/**
 * JMAP event source client (RFC 8620).
 *
 * Reads text/event-stream with fetch so the Authorization header stays on the request.
 */

import {
  MAX_FRAME_BYTES,
  frameByteLength,
  isStateChange,
  reconnectBackoffMs,
  sanitizeStateChange,
  type JmapPushMetrics,
  type StateChangeCallback
} from "./webSocketPush";

const EVENT_SOURCE_PATH_ERROR = "EventSource URL must be a same-origin path";

export function expandEventSourceUrl(
  template: string,
  params: { types: string[]; closeafter: "state" | "no"; ping: number }
): string {
  const url = template
    .replaceAll("{types}", encodeURIComponent(params.types.join(",")))
    .replaceAll("{closeafter}", encodeURIComponent(params.closeafter))
    .replaceAll("{ping}", encodeURIComponent(String(params.ping)));
  if (template.includes("\\") || url.includes("\\") || !url.startsWith("/") || url.startsWith("//")) {
    throw new Error(EVENT_SOURCE_PATH_ERROR);
  }
  return url;
}

export interface JmapEventSourceClientOptions {
  eventSourceUrl: string;
  authHeader: string;
  dataTypes?: string[];
  closeafter?: "state" | "no";
  ping?: number;
  onStateChange?: StateChangeCallback;
  onOpen?: () => void;
  onClose?: () => void;
  onError?: (error: unknown) => void;
  onConnectionFailure?: (consecutiveFailures: number) => void;
  debug?: boolean;
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

export class JmapEventSourceClient {
  private options: JmapEventSourceClientOptions;
  private abort: AbortController | null = null;
  private closed = false;
  private connected = false;
  private closeNotified = false;
  private consecutiveFailures = 0;
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  public metrics: JmapPushMetrics = {
    stateChangesReceived: 0,
    refreshesTriggered: 0,
    lastChangeAt: null,
    connectionOpenedAt: null
  };

  constructor(options: JmapEventSourceClientOptions) {
    this.options = {
      dataTypes: ["Email", "Mailbox"],
      closeafter: "no",
      ping: 30,
      ...options
    };
  }

  connect(): void {
    if (this.closed || this.abort) return;
    this.closeNotified = false;
    const controller = new AbortController();
    this.abort = controller;
    const url = expandEventSourceUrl(this.options.eventSourceUrl, {
      types: this.options.dataTypes ?? ["Email", "Mailbox"],
      closeafter: this.options.closeafter ?? "no",
      ping: this.options.ping ?? 30
    });
    void this.read(url, controller);
  }

  reconnectNow(): void {
    if (this.closed) return;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.reconnectAttempt = 0;
    if (this.connected || this.abort) return;
    this.connect();
  }

  isConnected(): boolean {
    return this.connected && !this.closed;
  }

  close(): void {
    this.closed = true;
    this.connected = false;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.abort?.abort();
    this.abort = null;
    this.notifyClose();
  }

  private notifyClose(): void {
    if (this.closeNotified) return;
    this.closeNotified = true;
    this.options.onClose?.();
  }

  private scheduleReconnect(): void {
    if (this.closed || this.reconnectTimer) return;
    const delay = reconnectBackoffMs(this.reconnectAttempt);
    this.reconnectAttempt += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  private async read(url: string, controller: AbortController): Promise<void> {
    try {
      const response = await fetch(url, {
        headers: {
          Authorization: this.options.authHeader,
          Accept: "text/event-stream"
        },
        signal: controller.signal
      });
      if (!response.ok || !response.body) {
        throw new Error("EventSource request failed");
      }

      this.connected = true;
      this.consecutiveFailures = 0;
      this.reconnectAttempt = 0;
      this.metrics.connectionOpenedAt = Date.now();
      this.options.onOpen?.();

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      while (!this.closed) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        if ((frameByteLength(buffer) ?? 0) > MAX_FRAME_BYTES) {
          console.warn(`[JmapEventSource] ignoring frame larger than ${MAX_FRAME_BYTES} bytes`);
          try {
            await reader.cancel();
          } catch {
            // The size limit is already decided.
          }
          throw new Error("EventSource buffer exceeded");
        }
        buffer = this.consume(buffer);
      }

      this.connected = false;
      this.notifyClose();
      if (!this.closed) this.scheduleReconnect();
    } catch (error) {
      this.connected = false;
      if (this.closed || isAbortError(error)) {
        this.notifyClose();
        return;
      }
      this.consecutiveFailures += 1;
      this.options.onConnectionFailure?.(this.consecutiveFailures);
      this.options.onError?.(error instanceof Error ? error : new Error("EventSource request failed"));
      if (!this.closed) this.scheduleReconnect();
    } finally {
      if (this.abort === controller) this.abort = null;
    }
  }

  private consume(buffer: string): string {
    let rest = buffer;
    while (rest.length > 0) {
      const lfAt = rest.indexOf("\n\n");
      const crlfAt = rest.indexOf("\r\n\r\n");
      let splitAt = -1;
      let splitLength = 0;
      if (lfAt >= 0 && (crlfAt < 0 || lfAt < crlfAt)) {
        splitAt = lfAt;
        splitLength = 2;
      } else if (crlfAt >= 0) {
        splitAt = crlfAt;
        splitLength = 4;
      }
      if (splitAt < 0) break;
      this.dispatch(rest.slice(0, splitAt));
      rest = rest.slice(splitAt + splitLength);
    }
    return rest;
  }

  private dispatch(block: string): void {
    let eventName = "message";
    const dataLines: string[] = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith(":")) continue;
      if (line.startsWith("event:")) {
        eventName = line.slice("event:".length).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice("data:".length).replace(/^ /, ""));
      }
    }
    if (eventName !== "state" || dataLines.length === 0) return;

    let parsed: unknown;
    try {
      parsed = JSON.parse(dataLines.join("\n"));
    } catch {
      return;
    }
    if (!isStateChange(parsed)) return;

    const change = sanitizeStateChange(parsed);
    this.metrics.stateChangesReceived += 1;
    this.metrics.lastChangeAt = Date.now();
    this.options.onStateChange?.(change);
  }
}
