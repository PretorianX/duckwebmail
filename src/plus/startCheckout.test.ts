import { afterEach, describe, expect, test, vi } from "vitest";

import { startPlusCheckout } from "./startCheckout";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("startPlusCheckout", () => {
  test("posts the person and returns the Stripe url", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({ orderId: "ord_1", url: "https://checkout.stripe.com/c/pay/cs_test" })
    }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await startPlusCheckout({
      mailbox: "alex@aelo.email",
      givenName: "Alex",
      surname: "Martin",
      phone: "+15551234567",
      restorationMailbox: "alex@example.com",
      billing: "annual",
      password: "correct horse 1"
    });

    expect(result).toEqual({ url: "https://checkout.stripe.com/c/pay/cs_test" });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/plus/checkout",
      expect.objectContaining({ method: "POST" })
    );
    const raw = fetchMock.mock.calls[0][1].body as string;
    expect(JSON.parse(raw).phone).toBe("+15551234567");
    expect(JSON.parse(raw).restorationMailbox).toBe("alex@example.com");
  });

  test("returns the server error code", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: false,
        json: async () => ({ error: "invalid_phone" })
      }))
    );
    const result = await startPlusCheckout({
      mailbox: "alex@aelo.email",
      givenName: "Alex",
      surname: "Martin",
      phone: "555",
      restorationMailbox: "alex@example.com",
      billing: "monthly"
    });
    expect(result).toEqual({ error: "invalid_phone" });
  });
});
