import { createRoot } from "react-dom/client";
import { act } from "react";
import { describe, expect, it } from "vitest";
import React from "react";

describe("React runtime", () => {
  it("runs on React 18 or 19 with the modern root API", () => {
    const major = Number(React.version.split(".")[0]);
    expect([18, 19]).toContain(major);
    expect(typeof createRoot).toBe("function");
  });

  it("renders through createRoot", () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);

    act(() => {
      root.render(<p>react-root-ok</p>);
    });

    expect(host.textContent).toBe("react-root-ok");

    act(() => {
      root.unmount();
    });
    host.remove();
  });
});
