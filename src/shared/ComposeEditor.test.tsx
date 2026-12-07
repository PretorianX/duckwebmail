import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";

import ComposeEditor from "./ComposeEditor";

describe("ComposeEditor toolbar", () => {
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
});
