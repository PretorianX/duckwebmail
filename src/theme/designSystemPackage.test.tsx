import { createRef } from "react";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  Input,
  MailDuckThemeProvider,
  Switch,
  colors
} from "@pretorianx/mailduck-design-system";

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), "../..");

function readJson(relativePath: string): Record<string, unknown> {
  return JSON.parse(readFileSync(join(packageRoot, relativePath), "utf8")) as Record<string, unknown>;
}

describe("@pretorianx/mailduck-design-system", () => {
  it("exports design tokens", () => {
    expect(colors).toBeDefined();
    expect(typeof colors).toBe("object");
  });

  it("is pinned to 0.7.0 with React 18 and 19 peers", () => {
    const appPackage = readJson("package.json") as {
      dependencies: Record<string, string>;
    };
    const installed = readJson("node_modules/@pretorianx/mailduck-design-system/package.json") as {
      version: string;
      peerDependencies: Record<string, string>;
    };

    expect(appPackage.dependencies["@pretorianx/mailduck-design-system"]).toBe("0.7.0");
    expect(installed.version).toBe("0.7.0");
    expect(installed.peerDependencies.react).toBe("^18.0.0 || ^19.0.0");
    expect(installed.peerDependencies["react-dom"]).toBe("^18.0.0 || ^19.0.0");
  });

  it("forwards refs through Input and Switch", () => {
    const inputRef = createRef<HTMLInputElement>();
    const switchRef = createRef<HTMLButtonElement>();

    render(
      <MailDuckThemeProvider mode="light">
        <Input ref={inputRef} label="Mailbox" defaultValue="inbox" />
        <Switch ref={switchRef} checked={false} onChange={() => undefined} aria-label="Notify" />
      </MailDuckThemeProvider>
    );

    expect(inputRef.current).toBeInstanceOf(HTMLInputElement);
    expect(inputRef.current).toHaveValue("inbox");
    expect(switchRef.current).toBeInstanceOf(HTMLButtonElement);
    expect(switchRef.current).toHaveAttribute("aria-label", "Notify");
  });
});
