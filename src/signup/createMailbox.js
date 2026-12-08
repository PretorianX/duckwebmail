const KNOWN = new Set([
    "reserved_local_part",
    "invalid_local_part",
    "invalid_domain",
    "invalid_password",
    "invalid_request",
    "address_taken",
    "rate_limited",
    "mailbox_not_created"
]);
export async function createMailbox(input) {
    let response;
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
    }
    catch {
        return { error: "network" };
    }
    if (response.status === 201) {
        const body = (await response.json());
        if (!body.email)
            return { error: "mailbox_not_created" };
        return { email: body.email };
    }
    const code = await readError(response);
    if (response.status === 409)
        return { error: "address_taken" };
    if (response.status === 429)
        return { error: "rate_limited" };
    if (code && KNOWN.has(code))
        return { error: code };
    return { error: "mailbox_not_created" };
}
async function readError(response) {
    try {
        const body = (await response.json());
        return typeof body.error === "string" ? body.error : null;
    }
    catch {
        return null;
    }
}
