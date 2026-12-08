import { afterEach, describe, expect, it, vi } from "vitest";

import { createMailbox } from "./createMailbox";

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

describe("createMailbox", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("posts the password and returns the new address", async () => {
    const fetchMock = vi.fn(async () => jsonResponse(201, { email: "alex@aelo.email" }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      createMailbox({ localPart: "alex", domain: "aelo.email", password: "River-stone-1" })
    ).resolves.toEqual({ email: "alex@aelo.email" });

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({
      localPart: "alex",
      domain: "aelo.email",
      password: "River-stone-1"
    });
  });

  it("maps a taken address and a reserved name", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse(409, { error: "address_taken" })));
    await expect(
      createMailbox({ localPart: "alex", domain: "aelo.email", password: "River-stone-1" })
    ).resolves.toEqual({ error: "address_taken" });

    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse(400, { error: "reserved_local_part" })));
    await expect(
      createMailbox({ localPart: "info", domain: "aelo.email", password: "River-stone-1" })
    ).resolves.toEqual({ error: "reserved_local_part" });
  });

  it("maps a network failure", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("offline"))));
    await expect(
      createMailbox({ localPart: "alex", domain: "aelo.email", password: "River-stone-1" })
    ).resolves.toEqual({ error: "network" });
  });
});
