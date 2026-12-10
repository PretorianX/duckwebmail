import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

function locationBlocks(text: string, marker: string): string[] {
  const blocks: string[] = [];
  let from = 0;
  while (from < text.length) {
    const begin = text.indexOf(marker, from);
    if (begin < 0) break;
    const open = text.indexOf("{", begin);
    let depth = 0;
    let end = open;
    for (; end < text.length; end += 1) {
      if (text[end] === "{") depth += 1;
      else if (text[end] === "}") {
        depth -= 1;
        if (depth === 0) {
          end += 1;
          break;
        }
      }
    }
    blocks.push(text.slice(begin, end));
    from = end;
  }
  return blocks;
}

function assertEventSourceBeforeGenericJmap(text: string, expectedPairs: number) {
  const eventMarker = "location ^~ /jmap/eventsource";
  const genericMarker = "location ^~ /jmap/ {";
  let from = 0;
  let pairs = 0;
  while (from < text.length) {
    const eventAt = text.indexOf(eventMarker, from);
    if (eventAt < 0) break;
    const jmapAt = text.indexOf(genericMarker, eventAt);
    expect(jmapAt).toBeGreaterThan(eventAt);
    pairs += 1;
    from = eventAt + eventMarker.length;
  }
  expect(pairs).toBe(expectedPairs);
}

describe("realtime proxy", () => {
  it("keeps the docker websocket open and strips the cookie", () => {
    const text = readFileSync(resolve("nginx/conf.d/mail.conf.template"), "utf8");
    const blocks = locationBlocks(text, "location ^~ /jmap/ws");
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toContain("proxy_pass https://stalwart-mail:443$uri;");
    expect(blocks[0]).toContain("proxy_set_header Authorization $ws_auth;");
    expect(blocks[0]).toContain('proxy_set_header Cookie "";');
    expect(blocks[0]).toContain("proxy_read_timeout 3600s;");
    expect(blocks[0]).toContain("proxy_send_timeout 3600s;");
    expect(blocks[0]).not.toContain("proxy_read_timeout 300s;");
  });

  it("streams the docker event source without buffering", () => {
    const text = readFileSync(resolve("nginx/conf.d/mail.conf.template"), "utf8");
    const blocks = locationBlocks(text, "location ^~ /jmap/eventsource");
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toContain("proxy_pass https://stalwart-mail:443;");
    expect(blocks[0]).toContain("proxy_buffering off;");
    expect(blocks[0]).toContain("proxy_cache off;");
    expect(blocks[0]).toContain("gzip off;");
    expect(blocks[0]).toContain("proxy_read_timeout 3600s;");
    expect(blocks[0]).toContain("proxy_send_timeout 3600s;");
    expect(blocks[0]).toContain("proxy_set_header Authorization $http_authorization;");
    expect(blocks[0]).toContain('proxy_set_header Cookie "";');
    expect(blocks[0]).toContain("proxy_hide_header WWW-Authenticate;");
    expect(blocks[0]).toContain("proxy_ssl_server_name on;");
    expect(blocks[0]).toContain("proxy_ssl_name mail.${DOMAIN_NAME};");
    expect(blocks[0]).toContain("proxy_ssl_verify on;");
    assertEventSourceBeforeGenericJmap(text, 1);
  });

  it("keeps both host websocket blocks open and strips the cookie", () => {
    const text = readFileSync(resolve("nginx/host/webmail.mail-duck.com.conf"), "utf8");
    const blocks = locationBlocks(text, "location ^~ /jmap/ws");
    expect(blocks).toHaveLength(2);
    for (const block of blocks) {
      expect(block).toContain("proxy_pass https://127.0.0.1:8443$uri;");
      expect(block).toContain("proxy_set_header Authorization $ws_auth;");
      expect(block).toContain('proxy_set_header Cookie "";');
      expect(block).toContain("proxy_read_timeout 3600s;");
      expect(block).toContain("proxy_send_timeout 3600s;");
      expect(block).not.toContain("proxy_read_timeout 300s;");
      expect(block).toContain("proxy_ssl_verify off;");
    }
  });

  it("streams both host event source locations without buffering", () => {
    const text = readFileSync(resolve("nginx/host/webmail.mail-duck.com.conf"), "utf8");
    const blocks = locationBlocks(text, "location ^~ /jmap/eventsource");
    expect(blocks).toHaveLength(2);
    for (const block of blocks) {
      expect(block).toContain("proxy_pass https://127.0.0.1:8443;");
      expect(block).toContain("proxy_buffering off;");
      expect(block).toContain("proxy_cache off;");
      expect(block).toContain("gzip off;");
      expect(block).toContain("proxy_read_timeout 3600s;");
      expect(block).toContain("proxy_send_timeout 3600s;");
      expect(block).toContain("proxy_set_header Authorization $http_authorization;");
      expect(block).toContain('proxy_set_header Cookie "";');
      expect(block).toContain("proxy_hide_header WWW-Authenticate;");
      expect(block).toContain("proxy_ssl_name $host;");
      expect(block).toContain("proxy_ssl_verify off;");
    }
    assertEventSourceBeforeGenericJmap(text, 2);
  });
});

const REQUIRED_CAPABILITIES = [
  "urn:ietf:params:jmap:core",
  "urn:ietf:params:jmap:mail",
  "urn:ietf:params:jmap:submission",
  "urn:ietf:params:jmap:vacationresponse",
  "urn:ietf:params:jmap:sieve",
  "urn:ietf:params:jmap:contacts",
  "urn:ietf:params:jmap:calendars"
];

function inspectSession(session: unknown): { status: number | null; stdout: string; stderr: string } {
  const script = readFileSync(resolve("scripts/verify-stalwart-jmap.sh"), "utf8");
  const fnAt = script.indexOf("inspect_session() {");
  const start = script.indexOf("node -e '", fnAt);
  const end = script.indexOf("' \"$session_file\"", start);
  const source = script.slice(start + "node -e '".length, end);
  const dir = mkdtempSync(join(tmpdir(), "jmap-session-"));
  const file = join(dir, "session.json");
  writeFileSync(file, JSON.stringify(session));
  try {
    const result = spawnSync(process.execPath, ["-e", source, file], { encoding: "utf8" });
    return { status: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function requiredSession(extra: Record<string, unknown> = {}) {
  const capabilities = Object.fromEntries(REQUIRED_CAPABILITIES.map((urn) => [urn, {}]));
  return {
    capabilities,
    accounts: { a: { name: "Duck", accountCapabilities: capabilities } },
    primaryAccounts: { "urn:ietf:params:jmap:mail": "a" },
    ...extra
  };
}

describe("stalwart capability report", () => {
  it("still fails when a required capability is absent", () => {
    const result = inspectSession({ capabilities: {}, accounts: {}, primaryAccounts: {} });
    expect(result.status).toBe(1);
    expect(result.stdout).toMatch(/\[MISSING\] urn:ietf:params:jmap:mail/);
  });

  it("reports websocket and eventSourceUrl without failing a complete session", () => {
    const missing = inspectSession(requiredSession());
    expect(missing.status).toBe(0);
    expect(missing.stdout).toMatch(/\[OK\s+\] urn:ietf:params:jmap:mail/);
    expect(missing.stdout).toMatch(/\[MISSING\] urn:ietf:params:jmap:websocket/);
    expect(missing.stdout).toMatch(/\[MISSING\] session\.eventSourceUrl/);

    const present = inspectSession(
      requiredSession({
        capabilities: {
          ...Object.fromEntries(REQUIRED_CAPABILITIES.map((urn) => [urn, {}])),
          "urn:ietf:params:jmap:websocket": { url: "https://mail.example/jmap/ws" }
        },
        eventSourceUrl: "/jmap/eventsource/?types={types}&closeafter={closeafter}&ping={ping}"
      })
    );
    expect(present.status).toBe(0);
    expect(present.stdout).toMatch(/\[OK\s+\] urn:ietf:params:jmap:websocket/);
    expect(present.stdout).toMatch(/\[OK\s+\] session\.eventSourceUrl/);
  });
});

describe("vite websocket proxy", () => {
  function assertProxyConfig(configFile: string) {
    const text = readFileSync(resolve(configFile), "utf8");
    const wsAt = text.indexOf('"/jmap/ws"');
    const genericAt = text.indexOf('"/jmap"', wsAt + 1);
    const block = text.slice(wsAt, genericAt);
    expect(block).toContain("proxyReqWs");
    expect(block).toContain("dwm_ws=Basic_");
    expect(block).toContain('proxyReq.setHeader("Authorization"');

    const script = `
      import { loadConfigFromFile } from "vite";
      import { resolve } from "node:path";
      const loaded = await loadConfigFromFile(
        { command: "serve", mode: "development" },
        resolve(${JSON.stringify(configFile)})
      );
      const proxy = loaded.config.server.proxy["/jmap/ws"];
      const headers = { cookie: "theme=dark; dwm_ws=Basic_abc+def/==; other=1" };
      const removed = [];
      const proxyReq = {
        path: "",
        setHeader(name, value) { headers[name] = value; },
        removeHeader(name) { removed.push(String(name).toLowerCase()); delete headers[name]; }
      };
      let listener;
      proxy.configure({ on(event, fn) { if (event === "proxyReqWs") listener = fn; } }, {});
      listener(proxyReq, {
        headers: { cookie: "theme=dark; dwm_ws=Basic_abc+def/==; other=1", host: "localhost:8002" },
        url: "/jmap/ws?access=secret"
      });
      process.stdout.write(JSON.stringify({
        authorization: headers.Authorization ?? null,
        path: proxyReq.path,
        removed,
        cookie: headers.cookie ?? null
      }));
    `;
    const result = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
      cwd: resolve("."),
      encoding: "utf8"
    });
    expect(result.status).toBe(0);
    const observed = JSON.parse(result.stdout) as {
      authorization: string | null;
      path: string;
      removed: string[];
      cookie: string | null;
    };
    expect(observed.authorization).toBe("Basic abc+def/==");
    expect(observed.path).toBe("/jmap/ws");
    expect(observed.path).not.toContain("secret");
    expect(observed.path).not.toContain("abc");
    expect(observed.removed).toContain("cookie");
    expect(observed.cookie).toBeNull();
  }

  it("rewrites dwm_ws cookie to Authorization and strips cookie in vite.config.ts", () => {
    assertProxyConfig("vite.config.ts");
  });

  it("copies the cookie rewrite onto the local websocket proxy when present", () => {
    if (!existsSync(resolve("vite.config.local.ts"))) return;
    assertProxyConfig("vite.config.local.ts");
  });
});
