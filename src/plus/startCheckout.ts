export type PlusBilling = "monthly" | "annual";

export type PlusCheckoutBody = {
  mailbox: string;
  givenName: string;
  surname: string;
  phone: string;
  restorationMailbox: string;
  billing: PlusBilling;
  password?: string;
};

export async function startPlusCheckout(
  body: PlusCheckoutBody
): Promise<{ url: string } | { error: string }> {
  let response: Response;
  try {
    response = await fetch("/api/plus/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body)
    });
  } catch {
    return { error: "network" };
  }
  const payload = (await response.json().catch(() => ({}))) as { url?: unknown; error?: unknown };
  if (!response.ok || typeof payload.url !== "string") {
    return { error: typeof payload.error === "string" ? payload.error : "stripe_unavailable" };
  }
  return { url: payload.url };
}

export async function readPlusOrder(orderId: string): Promise<{ status: string; mailbox: string } | { error: string }> {
  let response: Response;
  try {
    response = await fetch(`/api/plus/orders/${encodeURIComponent(orderId)}`, {
      headers: { Accept: "application/json" }
    });
  } catch {
    return { error: "network" };
  }
  const payload = (await response.json().catch(() => ({}))) as { status?: unknown; mailbox?: unknown; error?: unknown };
  if (!response.ok || typeof payload.status !== "string" || typeof payload.mailbox !== "string") {
    return { error: typeof payload.error === "string" ? payload.error : "not_found" };
  }
  return { status: payload.status, mailbox: payload.mailbox };
}
