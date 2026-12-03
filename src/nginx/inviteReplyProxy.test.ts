import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

function rsvpBlocks(text: string): string[] {
  const marker = "location ^~ /calendar/rsvp";
  const blocks: string[] = [];
  let from = 0;
  while (from < text.length) {
    const begin = text.indexOf(marker, from);
    if (begin < 0) break;
    blocks.push(text.slice(begin, text.indexOf("}", begin)));
    from = begin + marker.length;
  }
  return blocks;
}

describe("invite reply proxy", () => {
  it("sends the compose mail host reply path to Stalwart", () => {
    const text = readFileSync(resolve("nginx/conf.d/mail.conf.template"), "utf8");
    const blocks = rsvpBlocks(text);
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toContain("proxy_pass https://stalwart-mail:443;");
    const begin = text.indexOf("location ^~ /calendar/rsvp");
    expect(begin).toBeLessThan(text.indexOf("\n  location / {", begin));
  });

  it("sends both host mail names' reply path to Stalwart", () => {
    const text = readFileSync(resolve("nginx/host/webmail.mail-duck.com.conf"), "utf8");
    const blocks = rsvpBlocks(text);
    expect(blocks).toHaveLength(2);
    let from = 0;
    for (const block of blocks) {
      expect(block).toContain("proxy_pass https://127.0.0.1:8443;");
      const begin = text.indexOf("location ^~ /calendar/rsvp", from);
      expect(begin).toBeLessThan(text.indexOf("\n  location / {", begin));
      from = begin + 1;
    }
  });
});
