import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, test, vi } from "vitest";

import { AnchoredMenu } from "./AnchoredMenu";

const OPTIONS = [
  { id: "default", label: "Default" },
  { id: "inter", label: "Inter" },
  { id: "georgia", label: "Georgia" }
];

function Harness({ onSelect }: { onSelect: (id: string) => void }) {
  const [selectedId, setSelectedId] = useState("default");
  return (
    <AnchoredMenu
      label="Font"
      menuLabel="Choose font"
      title="Font family"
      options={OPTIONS}
      selectedId={selectedId}
      onSelect={(id) => {
        setSelectedId(id);
        onSelect(id);
      }}
    />
  );
}

describe("AnchoredMenu", () => {
  test("opens a short list without a full-screen dialog", async () => {
    const user = userEvent.setup();
    render(<Harness onSelect={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: "Font family" }));

    expect(screen.getByRole("listbox", { name: "Choose font" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  test("arrow keys move the highlight and Enter selects it", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(<Harness onSelect={onSelect} />);

    await user.click(screen.getByRole("button", { name: "Font family" }));
    const list = screen.getByRole("listbox", { name: "Choose font" });
    list.focus();
    await user.keyboard("{ArrowDown}{Enter}");

    expect(onSelect).toHaveBeenCalledWith("inter");
    expect(screen.queryByRole("listbox", { name: "Choose font" })).not.toBeInTheDocument();
  });

  test("Escape closes the list", async () => {
    const user = userEvent.setup();
    render(<Harness onSelect={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: "Font family" }));
    screen.getByRole("listbox", { name: "Choose font" }).focus();
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("listbox", { name: "Choose font" })).not.toBeInTheDocument();
  });
});
