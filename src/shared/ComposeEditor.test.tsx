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
});
