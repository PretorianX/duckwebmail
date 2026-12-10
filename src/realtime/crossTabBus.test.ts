import { afterEach, describe, expect, test, vi } from "vitest";

import { accountChannelKey, acquireRealtimeLeadership, CrossTabBus } from "./crossTabBus";

const openChannels: BroadcastChannel[] = [];
const openBuses: CrossTabBus[] = [];

function nextTurn(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 25);
  });
}

afterEach(() => {
  for (const bus of openBuses) bus.close();
  openBuses.length = 0;
  for (const channel of openChannels) channel.close();
  openChannels.length = 0;
  const locks = Object.getOwnPropertyDescriptor(Navigator.prototype, "locks");
  if (locks) delete (Navigator.prototype as unknown as { locks?: unknown }).locks;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("accountChannelKey", () => {
  test("hides the api url and account id behind a stable FNV-1a hash", () => {
    const key = accountChannelKey("/jmap", "user@example.com");

    expect(key).toBe("53c23a5dbd6903d4");
    expect(key).not.toContain("user@example.com");
    expect(key).not.toContain("jmap");
    expect(accountChannelKey("/jmap", "user@example.com")).toBe(key);
    expect(accountChannelKey("/jmap", "other@example.com")).not.toBe(key);
  });
});

describe("CrossTabBus", () => {
  test("delivers another tab's mutation on duckwebmail:rt plus the account hash", async () => {
    const key = accountChannelKey("/jmap", "user@example.com");
    const sender = new CrossTabBus(key);
    const receiver = new CrossTabBus(key);
    openBuses.push(sender, receiver);
    const received: Array<{ kind: string; action: string; emailId?: string }> = [];
    receiver.subscribe((mutation) => received.push(mutation));

    sender.publishLocalMutation({ kind: "email", action: "seen", emailId: "e1" });

    await vi.waitFor(() => {
      expect(received).toEqual([{ kind: "email", action: "seen", emailId: "e1" }]);
    });
    expect(JSON.stringify(received)).not.toContain("user@example.com");
    expect(JSON.stringify(received)).not.toContain("/jmap");
    expect(sender.tabId).not.toBe(receiver.tabId);
  });

  test("ignores a message from its own tab id", async () => {
    const key = accountChannelKey("/jmap", "acc");
    const bus = new CrossTabBus(key);
    openBuses.push(bus);
    const handler = vi.fn();
    bus.subscribe(handler);
    const raw = new BroadcastChannel(`duckwebmail:rt:${key}`);
    openChannels.push(raw);

    raw.postMessage({
      accountKey: key,
      tabId: bus.tabId,
      kind: "mutation",
      mutation: { kind: "mailbox", action: "rename", mailboxId: "mbx" }
    });
    await nextTurn();

    expect(handler).not.toHaveBeenCalled();
  });

  test("ignores a message for a different account key", async () => {
    const key = accountChannelKey("/jmap", "acc");
    const bus = new CrossTabBus(key);
    openBuses.push(bus);
    const handler = vi.fn();
    bus.subscribe(handler);
    const raw = new BroadcastChannel(`duckwebmail:rt:${key}`);
    openChannels.push(raw);

    raw.postMessage({
      accountKey: "ffffffffffffffff",
      tabId: "other-tab",
      kind: "mutation",
      mutation: { kind: "email", action: "seen", emailId: "e1" }
    });
    await nextTurn();

    expect(handler).not.toHaveBeenCalled();
  });

  test("ignores prototype pollution keys on the envelope and the mutation", async () => {
    const key = accountChannelKey("/jmap", "acc");
    const bus = new CrossTabBus(key);
    openBuses.push(bus);
    const handler = vi.fn();
    bus.subscribe(handler);
    const raw = new BroadcastChannel(`duckwebmail:rt:${key}`);
    openChannels.push(raw);
    const polluted = JSON.parse(
      JSON.stringify({
        accountKey: key,
        tabId: "other-tab",
        kind: "mutation",
        mutation: { kind: "email", action: "seen", emailId: "e1" }
      }).replace('"kind":"mutation"', '"__proto__":{"admin":true},"kind":"mutation"')
    ) as object;
    const nested = JSON.parse(
      `{"accountKey":${JSON.stringify(key)},"tabId":"other-tab","kind":"mutation","mutation":{"__proto__":{"admin":true},"kind":"email","action":"seen","emailId":"e1"}}`
    ) as object;

    raw.postMessage(polluted);
    raw.postMessage(nested);
    raw.postMessage({
      accountKey: key,
      tabId: "other-tab",
      kind: "mutation",
      constructor: { polluted: true },
      mutation: { kind: "email", action: "seen", emailId: "e1" }
    });
    await nextTurn();

    expect(handler).not.toHaveBeenCalled();
    expect(({} as { admin?: boolean }).admin).toBeUndefined();
  });

  test("ignores a non-object payload and an unknown kind", async () => {
    const key = accountChannelKey("/jmap", "acc");
    const bus = new CrossTabBus(key);
    openBuses.push(bus);
    const handler = vi.fn();
    bus.subscribe(handler);
    const raw = new BroadcastChannel(`duckwebmail:rt:${key}`);
    openChannels.push(raw);

    raw.postMessage("nope");
    raw.postMessage(null);
    raw.postMessage(["email"]);
    raw.postMessage({
      accountKey: key,
      tabId: "other-tab",
      kind: "steal",
      mutation: { kind: "email", action: "seen", emailId: "e1" }
    });
    raw.postMessage({
      accountKey: key,
      tabId: "other-tab",
      kind: "mutation",
      mutation: { kind: "thread", action: "seen" }
    });
    await nextTurn();

    expect(handler).not.toHaveBeenCalled();
  });

  test("stops delivery after unsubscribe", async () => {
    const key = accountChannelKey("/jmap", "acc");
    const sender = new CrossTabBus(key);
    const receiver = new CrossTabBus(key);
    openBuses.push(sender, receiver);
    const handler = vi.fn();
    const unsubscribe = receiver.subscribe(handler);
    unsubscribe();

    sender.publishLocalMutation({ kind: "mailbox", action: "delete", mailboxId: "mbx" });
    await nextTurn();

    expect(handler).not.toHaveBeenCalled();
  });

  test("does nothing when BroadcastChannel is missing", () => {
    const globalRecord = globalThis as unknown as { BroadcastChannel?: unknown };
    const saved = globalRecord.BroadcastChannel;
    delete globalRecord.BroadcastChannel;
    try {
      const bus = new CrossTabBus("abc");
      openBuses.push(bus);
      const handler = vi.fn();
      bus.subscribe(handler);

      expect(() => bus.publishLocalMutation({ kind: "email", action: "seen", emailId: "e1" })).not.toThrow();
      expect(handler).not.toHaveBeenCalled();
    } finally {
      globalRecord.BroadcastChannel = saved;
    }
  });

  test("delivers another tab's state change and status, and drops polluted or invalid ones", async () => {
    const key = accountChannelKey("/jmap", "acc");
    const sender = new CrossTabBus(key);
    const receiver = new CrossTabBus(key);
    openBuses.push(sender, receiver);
    const batches: Array<{ dirtyTypes: string[]; states: Record<string, string>; source: string }> = [];
    const statuses: string[] = [];
    const mutations = vi.fn();
    receiver.subscribe(mutations);
    receiver.subscribeStateChange((batch) => batches.push(batch));
    receiver.subscribeStatus((status) => statuses.push(status));

    sender.publishStateChangeBatch({
      dirtyTypes: ["Email", "Mailbox"],
      states: { Email: "s1", Mailbox: "m1" },
      source: "sse"
    });
    sender.publishStatus("fallback-sse");
    sender.publishStateChangeBatch({
      dirtyTypes: ["Email"],
      states: { Email: "nope" },
      source: "email" as "ws"
    });
    sender.publishStatus("hacked" as "offline");

    const raw = new BroadcastChannel(`duckwebmail:rt:${key}`);
    openChannels.push(raw);
    raw.postMessage(
      JSON.parse(
        `{"accountKey":${JSON.stringify(key)},"tabId":"other-tab","kind":"state-change","dirtyTypes":["Email"],"states":{"__proto__":{"admin":true},"Email":"s2"},"source":"ws"}`
      )
    );
    raw.postMessage({
      accountKey: key,
      tabId: "other-tab",
      kind: "state-change",
      dirtyTypes: ["Email"],
      states: { constructor: { polluted: true }, Email: "s3" },
      source: "ws"
    });
    raw.postMessage({
      accountKey: key,
      tabId: "other-tab",
      kind: "state-change",
      dirtyTypes: ["Email"],
      states: { prototype: "s4", Email: "s4" },
      source: "poll"
    });
    raw.postMessage({
      accountKey: key,
      tabId: "other-tab",
      kind: "state-change",
      dirtyTypes: ["Email"],
      states: { Email: "s5" },
      source: "carrier"
    });
    raw.postMessage({
      accountKey: key,
      tabId: "other-tab",
      kind: "status",
      status: "hacked"
    });
    raw.postMessage({
      accountKey: key,
      tabId: receiver.tabId,
      kind: "state-change",
      dirtyTypes: ["Email"],
      states: { Email: "own" },
      source: "ws"
    });
    raw.postMessage({
      accountKey: "ffffffffffffffff",
      tabId: "other-tab",
      kind: "status",
      status: "polling"
    });
    await vi.waitFor(() => {
      expect(batches).toEqual([
        { dirtyTypes: ["Email", "Mailbox"], states: { Email: "s1", Mailbox: "m1" }, source: "sse" }
      ]);
      expect(statuses).toEqual(["fallback-sse"]);
    });
    await nextTurn();
    expect(mutations).not.toHaveBeenCalled();
    expect(({} as { admin?: boolean }).admin).toBeUndefined();
  });

  test("does nothing when BroadcastChannel throws", () => {
    const globalRecord = globalThis as unknown as { BroadcastChannel?: unknown };
    const saved = globalRecord.BroadcastChannel;
    globalRecord.BroadcastChannel = class {
      constructor() {
        throw new Error("blocked");
      }
    };
    try {
      const bus = new CrossTabBus("abc");
      openBuses.push(bus);
      expect(() => bus.publishLocalMutation({ kind: "email", action: "seen", emailId: "e1" })).not.toThrow();
    } finally {
      globalRecord.BroadcastChannel = saved;
    }
  });
});

describe("acquireRealtimeLeadership", () => {
  test("becomes leader immediately when navigator.locks is missing", () => {
    const locks = Object.getOwnPropertyDescriptor(Navigator.prototype, "locks");
    Object.defineProperty(Navigator.prototype, "locks", { configurable: true, get: () => undefined });
    const seen: boolean[] = [];
    try {
      const release = acquireRealtimeLeadership("abc", (isLeader) => seen.push(isLeader));
      expect(seen).toEqual([true]);
      release();
      expect(seen).toEqual([true, false]);
    } finally {
      if (locks) Object.defineProperty(Navigator.prototype, "locks", locks);
      else delete (Navigator.prototype as unknown as { locks?: unknown }).locks;
    }
  });

  test("holds one leader and passes the lock on release", async () => {
    const names: string[] = [];
    installLockQueue(names);
    const key = accountChannelKey("/jmap", "user@example.com");
    const first: boolean[] = [];
    const second: boolean[] = [];

    const releaseFirst = acquireRealtimeLeadership(key, (isLeader) => first.push(isLeader));
    const releaseSecond = acquireRealtimeLeadership(key, (isLeader) => second.push(isLeader));
    await nextTurn();

    expect(names).toEqual([`duckwebmail:rt-leader:${key}`, `duckwebmail:rt-leader:${key}`]);
    expect(names[0]).not.toContain("user@example.com");
    expect(first).toEqual([true]);
    expect(second).toEqual([]);

    releaseFirst();
    await nextTurn();
    expect(first).toEqual([true, false]);
    expect(second).toEqual([true]);

    releaseSecond();
    await nextTurn();
    expect(second).toEqual([true, false]);
  });

  test("does not become leader when the request is aborted before the lock is granted", async () => {
    installLockQueue([]);
    let releaseHolder: () => void = () => {};
    void globalThis.navigator.locks.request("duckwebmail:rt-leader:held", () => {
      return new Promise<void>((resolve) => {
        releaseHolder = resolve;
      });
    });
    await nextTurn();
    const seen: boolean[] = [];
    const release = acquireRealtimeLeadership("held", (isLeader) => seen.push(isLeader));

    expect(seen).toEqual([]);
    release();
    await nextTurn();
    expect(seen).toEqual([]);

    releaseHolder();
    await nextTurn();
    expect(seen).toEqual([]);
  });

  test("becomes the only leader when navigator.locks.request throws", () => {
    Object.defineProperty(Navigator.prototype, "locks", {
      configurable: true,
      get: () => ({
        request() {
          throw new Error("locks blocked");
        }
      })
    });
    const seen: boolean[] = [];
    const release = acquireRealtimeLeadership("abc", (isLeader) => seen.push(isLeader));

    expect(seen).toEqual([true]);
    release();
    expect(seen).toEqual([true, false]);
  });

  test("becomes the only leader when navigator.locks.request rejects", async () => {
    Object.defineProperty(Navigator.prototype, "locks", {
      configurable: true,
      get: () => ({
        request() {
          return Promise.reject(new Error("locks blocked"));
        }
      })
    });
    const seen: boolean[] = [];
    const release = acquireRealtimeLeadership("abc", (isLeader) => seen.push(isLeader));
    await nextTurn();

    expect(seen).toEqual([true]);
    release();
    expect(seen).toEqual([true, false]);
  });

  test("stays offline when the lock request rejects after this tab released it", async () => {
    let rejectRequest: (reason: unknown) => void = () => {};
    Object.defineProperty(Navigator.prototype, "locks", {
      configurable: true,
      get: () => ({
        request() {
          return new Promise((_resolve, reject) => {
            rejectRequest = reject;
          });
        }
      })
    });
    const seen: boolean[] = [];
    const release = acquireRealtimeLeadership("abc", (isLeader) => seen.push(isLeader));
    release();
    rejectRequest(new Error("locks blocked"));
    await nextTurn();

    expect(seen).toEqual([]);
  });
});

function installLockQueue(names: string[]): void {
  type Job = {
    name: string;
    signal?: AbortSignal;
    callback: () => Promise<unknown> | unknown;
    resolve: (value: unknown) => void;
    reject: (reason: unknown) => void;
  };
  const queue: Job[] = [];
  let active: Job | null = null;

  const drop = (job: Job, reason: unknown) => {
    const index = queue.indexOf(job);
    if (index >= 0) queue.splice(index, 1);
    job.reject(reason);
  };

  const pump = () => {
    if (active) return;
    const job = queue.shift();
    if (!job) return;
    if (job.signal?.aborted) {
      job.reject(new DOMException("The operation was aborted.", "AbortError"));
      pump();
      return;
    }
    active = job;
    Promise.resolve()
      .then(() => job.callback())
      .then(
        (value) => {
          active = null;
          job.resolve(value);
          pump();
        },
        (reason: unknown) => {
          active = null;
          job.reject(reason);
          pump();
        }
      );
  };

  const locks = {
    request(name: string, optionsOrCallback: unknown, maybeCallback?: unknown) {
      names.push(name);
      const options =
        typeof optionsOrCallback === "function" ? {} : (optionsOrCallback as { signal?: AbortSignal });
      const callback = (
        typeof optionsOrCallback === "function" ? optionsOrCallback : maybeCallback
      ) as () => Promise<unknown> | unknown;
      return new Promise((resolve, reject) => {
        const job: Job = { name, signal: options.signal, callback, resolve, reject };
        if (options.signal) {
          options.signal.addEventListener(
            "abort",
            () => {
              if (active === job) return;
              drop(job, new DOMException("The operation was aborted.", "AbortError"));
            },
            { once: true }
          );
        }
        queue.push(job);
        pump();
      });
    }
  };

  Object.defineProperty(Navigator.prototype, "locks", {
    configurable: true,
    get: () => locks
  });
}
