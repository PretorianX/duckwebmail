import { afterEach, describe, expect, test } from "vitest";

import { buildDeployEnvPayload } from "../server.mjs";

const KEY = "VITE_LOGIN_EMAIL_PLACEHOLDER";

describe("buildDeployEnvPayload", () => {
  const previous = process.env[KEY];

  afterEach(() => {
    if (previous === undefined) delete process.env[KEY];
    else process.env[KEY] = previous;
  });

  test("copies the login email placeholder into the runtime env", () => {
    process.env[KEY] = "e.g. yourmail@pure-email.com";

    expect(buildDeployEnvPayload()[KEY]).toBe("e.g. yourmail@pure-email.com");
  });
});
