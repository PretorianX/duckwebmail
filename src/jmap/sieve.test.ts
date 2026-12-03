import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_SIEVE_STATE,
  hasJmapSieveCapability,
  loadSieveState,
  parseEmbeddedSieveState,
  saveSieveState,
  serializeManagedSieveScript,
  validateSieveScriptOnServer
} from "./sieve";
import type { AuthState } from "../auth/AuthContext";

function makeAuth(withSieveCap = true): AuthState {
  return {
    authHeader: "Basic dGVzdDp0ZXN0",
    accountId: "acc1",
    session: {
      apiUrl: "/jmap",
      downloadUrl: "/jmap/download/{accountId}/{blobId}/{name}?type={type}",
      uploadUrl: "/jmap/upload/{accountId}/{name}?type={type}",
      accounts: {
        acc1: {
          name: "user@duckmail.com",
          accountCapabilities: withSieveCap
            ? { "urn:ietf:params:jmap:sieve": {} }
            : {}
        }
      },
      capabilities: withSieveCap
        ? {
            "urn:ietf:params:jmap:core": {},
            "urn:ietf:params:jmap:sieve": {}
          }
        : { "urn:ietf:params:jmap:core": {} }
    }
  };
}

describe("jmap/sieve", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("detects urn:ietf:params:jmap:sieve capability on session or account", () => {
    expect(hasJmapSieveCapability(makeAuth(true).session, "acc1")).toBe(true);
    expect(hasJmapSieveCapability(makeAuth(false).session, "acc1")).toBe(false);
  });

  it("round-trips structured filters, vacation, and forwarding inside a compiled RFC 5228 script", () => {
    const state = {
      ...DEFAULT_SIEVE_STATE,
      filters: [
        {
          id: "r1",
          name: "Invoices",
          enabled: true,
          matchMode: "all" as const,
          conditions: [
            { id: "c1", field: "from" as const, operator: "contains" as const, value: "stripe.com" }
          ],
          actions: [
            { id: "a1", type: "move_to" as const, folder: "Billing", createFolderIfMissing: true }
          ],
          stopProcessing: true
        }
      ]
    };

    const script = serializeManagedSieveScript(state);
    expect(script).toContain('fileinto :create "Billing";');

    const parsed = parseEmbeddedSieveState(script);
    expect(parsed?.filters).toHaveLength(1);
    expect(parsed?.filters[0].name).toBe("Invoices");
  });

  it("wraps an unmanaged server Sieve script as a readOnly rule instead of discarding it", async () => {
    const auth = makeAuth(true);
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
      const body = JSON.parse(String(init?.body ?? "{}"));
      const firstCall = body.methodCalls?.[0];
      if (firstCall?.[0] === "SieveScript/get") {
        return new Response(
          JSON.stringify({
            methodResponses: [
              [
                "SieveScript/get",
                {
                  accountId: "acc1",
                  state: "s1",
                  list: [
                    {
                      id: "scr-1",
                      name: "custom",
                      blobId: "blob-custom",
                      isActive: true
                    }
                  ]
                },
                firstCall[2]
              ]
            ]
          }),
          { status: 200 }
        );
      }
      return new Response('if header :is "X-Test" "1" { keep; }', { status: 200 });
    });

    const loaded = await loadSieveState(auth);
    expect(loaded.filters).toHaveLength(1);
    expect(loaded.filters[0].readOnly).toBe(true);
    expect(loaded.filters[0].sieveSource).toContain('header :is "X-Test" "1"');
  });

  it("uploads script blob and calls SieveScript/set when saving to a JMAP Sieve server", async () => {
    const auth = makeAuth(true);
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
      const urlStr = String(url);
      if (urlStr.startsWith("/jmap/upload/")) {
        return new Response(JSON.stringify({ blobId: "blob-new-1" }), { status: 200 });
      }
      const body = JSON.parse(String(init?.body ?? "{}"));
      const responses = (body.methodCalls ?? []).map(([name, , callId]: [string, unknown, string]) => {
        if (name === "SieveScript/get") {
          return ["SieveScript/get", { accountId: "acc1", list: [] }, callId];
        }
        return [
          "SieveScript/set",
          { accountId: "acc1", created: { mailduck: { id: "scr-md" } } },
          callId
        ];
      });
      return new Response(JSON.stringify({ methodResponses: responses }), { status: 200 });
    });

    const nextState = {
      ...DEFAULT_SIEVE_STATE,
      forwarding: {
        enabled: true,
        addresses: ["ops@duckmail.com"],
        keepCopy: true,
        runBeforeFilters: true
      }
    };

    await saveSieveState(auth, nextState);
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    const uploadCallUrl = String(fetchSpy.mock.calls.find(([u]) => String(u).startsWith("/jmap/upload/"))?.[0]);
    expect(uploadCallUrl).toBe("/jmap/upload/acc1/mailduck.sieve?type=application%2Fsieve");
  });

  it("hoists require statements from readOnly custom scripts and avoids overwriting unmanaged mailduck script", async () => {
    const auth = makeAuth(true);
    const createdNames: string[] = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
      const urlStr = String(url);
      if (urlStr.startsWith("/jmap/upload/")) {
        return new Response(JSON.stringify({ blobId: "blob-managed-1" }), { status: 200 });
      }
      if (urlStr.startsWith("/jmap/download/")) {
        return new Response('require ["subaddress"];\nif address :detail :is "to" "plus" { keep; }', {
          status: 200
        });
      }
      const body = JSON.parse(String(init?.body ?? "{}"));
      const responses = (body.methodCalls ?? []).map(
        ([name, args, callId]: [string, Record<string, unknown>, string]) => {
          if (name === "SieveScript/get") {
            return [
              "SieveScript/get",
              {
                accountId: "acc1",
                list: [{ id: "scr-user", name: "mailduck", blobId: "blob-user", isActive: true }]
              },
              callId
            ];
          }
          const createdMap = (args.create ?? {}) as Record<string, { name: string }>;
          for (const entry of Object.values(createdMap)) {
            createdNames.push(entry.name);
          }
          return [
            "SieveScript/set",
            { accountId: "acc1", created: { managed: { id: "scr-managed" } } },
            callId
          ];
        }
      );
      return new Response(JSON.stringify({ methodResponses: responses }), { status: 200 });
    });

    const loaded = await loadSieveState(auth);
    const compiled = serializeManagedSieveScript({
      ...loaded,
      forwarding: {
        enabled: true,
        addresses: ["archive@duckmail.com"],
        keepCopy: true,
        runBeforeFilters: true
      }
    });

    const requireMatches = compiled.match(/^require\s+\[[^\]]*\];/gm) ?? [];
    expect(requireMatches).toHaveLength(1);
    expect(requireMatches[0]).toContain('"subaddress"');
    expect(requireMatches[0]).toContain('"copy"');
    expect(compiled).toContain('address :detail :is "to" "plus"');

    await saveSieveState(auth, loaded);
    expect(createdNames).toEqual(["mailduck-managed"]);
  });

  it("reports SieveScript/validate syntax errors and valid confirmations", async () => {
    const auth = makeAuth(true);
    let serverError: { type: string; description: string } | null = {
      type: "invalidSieve",
      description: "line 3: unknown command"
    };

    vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
      if (String(url).startsWith("/jmap/upload/")) {
        return new Response(JSON.stringify({ blobId: "blob-val-1" }), { status: 200 });
      }
      const body = JSON.parse(String(init?.body ?? "{}"));
      const callId = body.methodCalls[0][2];
      return new Response(
        JSON.stringify({
          methodResponses: [
            ["SieveScript/validate", { accountId: "acc1", error: serverError }, callId]
          ]
        }),
        { status: 200 }
      );
    });

    const invalidRes = await validateSieveScriptOnServer(auth, "badcommand;");
    expect(invalidRes).toEqual({
      valid: false,
      error: "line 3: unknown command"
    });

    serverError = null;
    const validRes = await validateSieveScriptOnServer(auth, "keep;");
    expect(validRes).toEqual({ valid: true });
  });
});
