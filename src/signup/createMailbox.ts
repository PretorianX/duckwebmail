export type CreateMailboxError =
  | "reserved_local_part"
  | "invalid_local_part"
  | "invalid_domain"
  | "invalid_password"
  | "invalid_request"
  | "address_taken"
  | "rate_limited"
  | "mailbox_not_created"
  | "network";

const KNOWN: ReadonlySet<string> = new Set([
  "reserved_local_part",
  "invalid_local_part",
  "invalid_domain",
  "invalid_password",
  "invalid_request",
  "address_taken",
  "rate_limited",
  "mailbox_not_created"
]);

export async function createMailbox(input: {
  localPart: string;
  domain: string;
  password: string;
}): Promise<{ email: string } | { error: CreateMailboxError }> {
  let response: Response;
  try {
    response = await fetch("/api/signup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        localPart: input.localPart,
        domain: input.domain,
        password: input.password
      })
    });
  } catch {
    return { error: "network" };
  }
  if (response.status === 201) {
    const body = (await response.json()) as { email?: string };
    if (!body.email) return { error: "mailbox_not_created" };
    return { email: body.email };
  }
  const code = await readError(response);
  if (response.status === 409) return { error: "address_taken" };
  if (response.status === 429) return { error: "rate_limited" };
  if (code && KNOWN.has(code)) return { error: code as CreateMailboxError };
  return { error: "mailbox_not_created" };
}

async function readError(response: Response): Promise<string | null> {
  try {
    const body = (await response.json()) as { error?: string };
    return typeof body.error === "string" ? body.error : null;
  } catch {
    return null;
  }
}
