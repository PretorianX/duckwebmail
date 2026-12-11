import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";

import ComposeEditor from "./ComposeEditor";
import { SIGNATURE_STORAGE_KEY } from "./signatures";

describe("ComposeEditor toolbar", () => {
  afterEach(() => {
    localStorage.removeItem(SIGNATURE_STORAGE_KEY);
  });

  test("shows bold, italic, underline, and redo on the toolbar", () => {
    render(<ComposeEditor valueHtml="<p>Hello</p>" onChangeHtml={() => {}} />);

    expect(screen.getByRole("button", { name: "Bold" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Italic" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Underline" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Redo" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  test("font control opens a listbox, not a full-screen dialog", async () => {
    const user = userEvent.setup();
    render(<ComposeEditor valueHtml="<p>Hello</p>" onChangeHtml={() => {}} />);

    await user.click(screen.getByRole("button", { name: "Font family" }));

    expect(screen.getByRole("listbox", { name: "Choose font" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  test("offers only fonts the page loads, plus Georgia and monospace", async () => {
    const user = userEvent.setup();
    render(<ComposeEditor valueHtml="<p>Hello</p>" onChangeHtml={() => {}} />);

    await user.click(screen.getByRole("button", { name: "Font family" }));

    expect(screen.getByRole("option", { name: "Noto Sans" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Inter" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Nunito" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Georgia" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Monospace" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Times New Roman" })).not.toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Roboto" })).not.toBeInTheDocument();
  });

  test("signature selector sits with the font size control and replaces only the signature block", async () => {
    localStorage.setItem(
      SIGNATURE_STORAGE_KEY,
      JSON.stringify({
        defaultId: "a",
        items: [
          { id: "a", name: "Work", text: "Work text", html: "<p>Work</p>" },
          { id: "b", name: "Home", text: "Home text", html: "<p>Home</p>" }
        ]
      })
    );
    const onChangeHtml = vi.fn();
    const user = userEvent.setup();
    render(
      <ComposeEditor
        valueHtml='<p>Hello team</p><div data-signature="a"><p>Work</p></div>'
        onChangeHtml={onChangeHtml}
      />
    );

    const toolbar = screen.getByRole("toolbar", { name: "Formatting" });
    const sizeButton = screen.getByRole("button", { name: "Font size" });
    const signatureButton = screen.getByRole("button", { name: "Choose signature" });
    expect(toolbar).toContainElement(sizeButton);
    expect(toolbar).toContainElement(signatureButton);

    const message = screen.getByLabelText("Message body");
    expect(await screen.findByText("Hello team")).toBeInTheDocument();
    expect(message).toHaveTextContent("Work");

    await user.click(signatureButton);
    await user.click(screen.getByRole("option", { name: "Home" }));

    expect(onChangeHtml).toHaveBeenCalled();
    const html = String(onChangeHtml.mock.calls.at(-1)?.[0]);
    expect(html).toContain("Hello team");
    expect(html).toContain("Home");
    expect(html).not.toContain("Work");
    expect(html).toContain('data-signature="b"');
  });
});
