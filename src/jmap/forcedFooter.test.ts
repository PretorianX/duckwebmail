import { afterEach, describe, expect, test } from "vitest";

import { appendForcedFooter } from "./forcedFooter";

const LABEL = "Sent from Example";
const HREF = "https://example.com/mail";
const HTML = "<p>Hello</p>";
const TEXT = "Hello";

afterEach(() => {
  delete window.__DUCKWEBMAIL_ENV__;
});

function setFooter(label: string | undefined, href: string | undefined) {
  window.__DUCKWEBMAIL_ENV__ = {
    ...(label === undefined ? {} : { VITE_FORCED_FOOTER_LABEL: label }),
    ...(href === undefined ? {} : { VITE_FORCED_FOOTER_HREF: href })
  };
}

describe("appendForcedFooter", () => {
  test("appends one https link when both values are set", () => {
    setFooter(` ${LABEL} `, ` ${HREF} `);

    expect(appendForcedFooter({ html: HTML, text: TEXT })).toEqual({
      html: `<p>Hello</p><p><a href="${HREF}">${LABEL}</a></p>`,
      text: `${TEXT}\n\n${LABEL} ${HREF}`
    });
  });

  test("appends nothing when one value is blank", () => {
    setFooter("   ", HREF);
    expect(appendForcedFooter({ html: HTML, text: TEXT })).toEqual({ html: HTML, text: TEXT });

    setFooter(LABEL, " ");
    expect(appendForcedFooter({ html: HTML, text: TEXT })).toEqual({ html: HTML, text: TEXT });
  });

  test("appends nothing when the href is not https", () => {
    setFooter(LABEL, "http://example.com/mail");

    expect(appendForcedFooter({ html: HTML, text: TEXT })).toEqual({ html: HTML, text: TEXT });
  });

  test("keeps a single footer when append runs twice", () => {
    setFooter(LABEL, HREF);

    const once = appendForcedFooter({ html: HTML, text: TEXT });
    const twice = appendForcedFooter(once);

    expect(twice).toEqual(once);
    expect(twice.html.match(/<a\b/g)).toHaveLength(1);
    expect(twice.text.match(/https:\/\/example.com\/mail/g)).toHaveLength(1);
  });
});
