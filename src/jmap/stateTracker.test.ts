import { beforeEach, describe, expect, test } from "vitest";

import {
  clearAccountStates,
  clearAllStates,
  getServerState,
  isSelfEcho,
  recordLocalMutationState,
  recordServerState
} from "./stateTracker";

beforeEach(() => {
  clearAllStates();
});

describe("stateTracker", () => {
  test("returns the server state stored for one api, account, and data type", () => {
    recordServerState("https://mail.example/jmap", "acc-1", "Email", "s1");

    expect(getServerState("https://mail.example/jmap", "acc-1", "Email")).toBe("s1");
    expect(getServerState("https://mail.example/jmap", "acc-1", "Mailbox")).toBeUndefined();
    expect(getServerState("https://mail.example/jmap", "acc-2", "Email")).toBeUndefined();
    expect(getServerState("https://other.example/jmap", "acc-1", "Email")).toBeUndefined();
  });

  test("replaces the server state when the same key is recorded again", () => {
    recordServerState("/jmap", "acc", "Email", "s1");
    recordServerState("/jmap", "acc", "Email", "s2");

    expect(getServerState("/jmap", "acc", "Email")).toBe("s2");
  });

  test("matches a recorded local mutation state on later checks", () => {
    recordLocalMutationState("/jmap", "acc", "Email", "local-1");

    expect(isSelfEcho("/jmap", "acc", "Email", "local-1")).toBe(true);
    expect(isSelfEcho("/jmap", "acc", "Email", "local-1")).toBe(true);
    expect(isSelfEcho("/jmap", "acc", "Email", "other")).toBe(false);
    expect(isSelfEcho("/jmap", "acc", "Mailbox", "local-1")).toBe(false);
    expect(isSelfEcho("/jmap", "acc", "Email", undefined)).toBe(false);
  });

  test("does not treat a stored server state as a self echo", () => {
    recordServerState("/jmap", "acc", "Email", "s1");

    expect(isSelfEcho("/jmap", "acc", "Email", "s1")).toBe(false);
  });

  test("drops the oldest local mutation state after 20 newer states", () => {
    for (let i = 1; i <= 21; i += 1) {
      recordLocalMutationState("/jmap", "acc", "Email", `st-${i}`);
    }

    expect(isSelfEcho("/jmap", "acc", "Email", "st-1")).toBe(false);
    expect(isSelfEcho("/jmap", "acc", "Email", "st-2")).toBe(true);
    expect(isSelfEcho("/jmap", "acc", "Email", "st-21")).toBe(true);
  });

  test("keeps a repeated local mutation state inside the latest 20", () => {
    recordLocalMutationState("/jmap", "acc", "Email", "keep");
    for (let i = 1; i <= 19; i += 1) {
      recordLocalMutationState("/jmap", "acc", "Email", `st-${i}`);
    }
    recordLocalMutationState("/jmap", "acc", "Email", "keep");
    recordLocalMutationState("/jmap", "acc", "Email", "newest");

    expect(isSelfEcho("/jmap", "acc", "Email", "keep")).toBe(true);
    expect(isSelfEcho("/jmap", "acc", "Email", "st-1")).toBe(false);
    expect(isSelfEcho("/jmap", "acc", "Email", "st-2")).toBe(true);
    expect(isSelfEcho("/jmap", "acc", "Email", "newest")).toBe(true);
  });

  test("clearAccountStates removes that account only, including a shorter account id prefix", () => {
    recordServerState("/jmap", "acc", "Email", "one");
    recordLocalMutationState("/jmap", "acc", "Mailbox", "local-mbx");
    recordServerState("/jmap", "acc-2", "Email", "two");

    clearAccountStates("/jmap", "acc");

    expect(getServerState("/jmap", "acc", "Email")).toBeUndefined();
    expect(isSelfEcho("/jmap", "acc", "Mailbox", "local-mbx")).toBe(false);
    expect(getServerState("/jmap", "acc-2", "Email")).toBe("two");
  });

  test("clearAllStates removes every account", () => {
    recordServerState("/jmap", "a", "Email", "s");
    recordLocalMutationState("/jmap", "b", "Mailbox", "m");

    clearAllStates();

    expect(getServerState("/jmap", "a", "Email")).toBeUndefined();
    expect(isSelfEcho("/jmap", "b", "Mailbox", "m")).toBe(false);
  });

  test("stores prototype-like keys without adding fields to objects", () => {
    recordServerState("__proto__", "constructor", "prototype", "safe");
    recordLocalMutationState("__proto__", "constructor", "prototype", "echo");

    expect(getServerState("__proto__", "constructor", "prototype")).toBe("safe");
    expect(isSelfEcho("__proto__", "constructor", "prototype", "echo")).toBe(true);
    expect(Object.prototype).not.toHaveProperty("safe");
    expect(Object.prototype).not.toHaveProperty("echo");
    expect(({} as Record<string, unknown>).safe).toBeUndefined();
  });
});
