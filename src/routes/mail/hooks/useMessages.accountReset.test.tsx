import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import type { JmapSession } from "../../../jmap/normalizeSession";
import { useMessages } from "./useMessages";

vi.mock("../../../jmap/PaginationController", () => {
  class PaginationController {
    initQuery() {
      return Promise.resolve();
    }
    reset() {}
    getState() {
      return null;
    }
    updateItem() {}
    removeItem() {}
    loadNextPage() {
      return Promise.resolve();
    }
    applyPendingNewMessages() {}
    refreshHead() {
      return Promise.resolve([]);
    }
    syncChanges() {
      return Promise.resolve({ arrived: [], autoInserted: false, updatedIds: [], removedIds: [] });
    }
  }
  return { PaginationController };
});

vi.mock("../../../jmap/email", async () => {
  const actual = await vi.importActual<typeof import("../../../jmap/email")>("../../../jmap/email");
  return {
    ...actual,
    getEmailBody: vi.fn(async () => ({
      html: '<img src="cid:logo@duck">',
      text: "hello",
      bodyStructure: { cid: "logo@duck", blobId: "blob-1", type: "image/png", name: "logo.png" }
    }))
  };
});

const revoked: string[] = [];

function authFor(accountId: string) {
  const session: JmapSession = {
    apiUrl: "/jmap",
    downloadUrl: "/jmap/download/{accountId}/{blobId}/{name}",
    uploadUrl: "/jmap/upload/{accountId}",
    accounts: {},
    capabilities: {}
  };
  return { accountId, authHeader: "Basic abc", session };
}

beforeEach(() => {
  revoked.length = 0;
  URL.createObjectURL = () => "blob:duck-1";
  URL.revokeObjectURL = (url: string) => {
    revoked.push(String(url));
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      ok: true,
      blob: async () => new Blob(["png"], { type: "image/png" })
    }))
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("useMessages account switch", () => {
  test("clears open messages, bodies, and blob urls when the account changes and the folder stays", async () => {
    const { result, rerender } = renderHook(
      ({ auth }) =>
        useMessages({
          auth,
          folderId: "inbox",
          isDesktop: true,
          mailboxes: [],
          loadMailboxes: async () => {}
        }),
      { initialProps: { auth: authFor("acc-a") } }
    );

    await act(async () => {
      result.current.setExpandedMessageIds(new Set(["m1"]));
      await result.current.ensureBodyLoaded("m1");
    });

    expect(result.current.expandedMessageIds.has("m1")).toBe(true);
    expect(result.current.messageBodies.get("m1")?.objectUrls).toEqual(["blob:duck-1"]);

    await act(async () => {
      rerender({ auth: authFor("acc-b") });
    });

    expect(result.current.expandedMessageIds.size).toBe(0);
    expect(result.current.messageBodies.size).toBe(0);
    expect(revoked).toContain("blob:duck-1");
  });
});
