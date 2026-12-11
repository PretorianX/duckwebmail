import { useRef, useState } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ContactRef } from "@pretorianx/mailduck-design-system";
import { describe, expect, test, vi } from "vitest";

import type { ComposeDraft } from "../types";
import { ComposeModal } from "./ComposeModal";

vi.mock("../../../shared/ComposeEditor", () => ({
  default: function ComposeEditorMock() {
    return <div data-testid="compose-editor" />;
  }
}));

const contacts: ContactRef[] = [
  {
    id: "ada",
    bookId: "personal",
    kind: "individual",
    displayName: "Ada Lovelace",
    emails: [{ value: "ada@mail.test" }]
  },
  {
    id: "ned",
    bookId: "personal",
    kind: "individual",
    displayName: "Ned",
    emails: [{ value: "ned@example.test" }]
  },
  {
    id: "bob",
    bookId: "personal",
    kind: "individual",
    displayName: "Bob Baker",
    emails: [{ value: "bob@bakery.test" }]
  }
];

function Harness({ initialTo = "" }: { initialTo?: string }) {
  const [composeDraft, setComposeDraft] = useState<ComposeDraft>({
    from: "ada@mail.test",
    to: initialTo,
    cc: "",
    bcc: "",
    subject: "",
    body: ""
  });
  const [composeShowCc, setComposeShowCc] = useState(false);
  const [composeShowBcc, setComposeShowBcc] = useState(false);
  const [scheduleEnabled, setScheduleEnabled] = useState(false);
  const [scheduledFor, setScheduledFor] = useState("");
  const [sendMenuOpen, setSendMenuOpen] = useState(false);
  const [attachments, setAttachments] = useState<File[]>([]);
  const [, setInlineImagesByCid] = useState<Record<string, File>>({});
  const sendMenuRef = useRef<HTMLDivElement | null>(null);
  const attachmentsInputRef = useRef<HTMLInputElement | null>(null);
  const scheduledForInputRef = useRef<HTMLInputElement | null>(null);

  return (
    <ComposeModal
      isDesktop
      activeProfileName="Ada"
      composeDraft={composeDraft}
      setComposeDraft={setComposeDraft}
      composeError={null}
      composeBusy={false}
      composeShowCc={composeShowCc}
      setComposeShowCc={setComposeShowCc}
      composeShowBcc={composeShowBcc}
      setComposeShowBcc={setComposeShowBcc}
      scheduleEnabled={scheduleEnabled}
      setScheduleEnabled={setScheduleEnabled}
      scheduledFor={scheduledFor}
      setScheduledFor={setScheduledFor}
      sendMenuOpen={sendMenuOpen}
      setSendMenuOpen={setSendMenuOpen}
      attachments={attachments}
      setAttachments={setAttachments}
      setInlineImagesByCid={setInlineImagesByCid}
      sendMenuRef={sendMenuRef}
      attachmentsInputRef={attachmentsInputRef}
      scheduledForInputRef={scheduledForInputRef}
      isComposeDirty={false}
      onMinimize={() => undefined}
      onDiscard={() => undefined}
      onSaveDraft={async () => undefined}
      onSend={async () => undefined}
      onOpenSchedulePicker={() => undefined}
      setComposeCancelConfirmOpen={() => undefined}
      contacts={contacts}
    />
  );
}

describe("compose address book", () => {
  test("one letter opens name and email matches", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const to = screen.getByRole("textbox", { name: "To" });

    await user.type(to, "v");
    const byName = await screen.findByRole("listbox", { name: "To contact suggestions" });
    expect(within(byName).getByRole("option", { name: "Ada Lovelace ada@mail.test" })).toBeInTheDocument();
    expect(within(byName).queryByRole("option", { name: /Ned/ })).not.toBeInTheDocument();

    await user.clear(to);
    await user.type(to, "x");
    const byEmail = await screen.findByRole("listbox", { name: "To contact suggestions" });
    expect(within(byEmail).getByRole("option", { name: "Ned ned@example.test" })).toBeInTheDocument();
    expect(within(byEmail).queryByRole("option", { name: /Ada Lovelace/ })).not.toBeInTheDocument();
  });

  test("To, Cc, and Bcc suggest contacts", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.type(screen.getByRole("textbox", { name: "To" }), "x");
    expect(await screen.findByRole("listbox", { name: "To contact suggestions" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "CC" }));
    await user.type(screen.getByRole("textbox", { name: "CC" }), "x");
    expect(await screen.findByRole("listbox", { name: "CC contact suggestions" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "BCC" }));
    await user.type(screen.getByRole("textbox", { name: "BCC" }), "x");
    expect(await screen.findByRole("listbox", { name: "BCC contact suggestions" })).toBeInTheDocument();
  });

  test("the address book picker inserts an address on To, Cc, and Bcc", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    async function pick(contactName: string) {
      const openers = screen.getAllByRole("button", { name: "Open address book" });
      await user.click(openers[openers.length - 1]);
      const dialog = await screen.findByRole("dialog", { name: "Address book" });
      await user.click(within(dialog).getByRole("button", { name: contactName }));
      expect(screen.queryByRole("dialog", { name: "Address book" })).not.toBeInTheDocument();
    }

    await pick("Ada Lovelace ada@mail.test");
    expect(screen.getByRole("textbox", { name: "To" })).toHaveValue("ada@mail.test");

    await user.click(screen.getByRole("button", { name: "CC" }));
    await pick("Ned ned@example.test");
    expect(screen.getByRole("textbox", { name: "CC" })).toHaveValue("ned@example.test");

    await user.click(screen.getByRole("button", { name: "BCC" }));
    await pick("Bob Baker bob@bakery.test");
    expect(screen.getByRole("textbox", { name: "BCC" })).toHaveValue("bob@bakery.test");
    expect(screen.getAllByRole("button", { name: "Open address book" })).toHaveLength(3);
  });

  test("arrow keys move and Enter selects a contact", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const to = screen.getByRole("textbox", { name: "To" });
    await user.type(to, "a");

    const list = await screen.findByRole("listbox", { name: "To contact suggestions" });
    expect(within(list).getAllByRole("option")[0]).toHaveAttribute("aria-selected", "true");

    await user.keyboard("{ArrowDown}");
    expect(within(list).getAllByRole("option")[1]).toHaveAttribute("aria-selected", "true");
    expect(to).toHaveValue("a");

    await user.keyboard("{ArrowUp}");
    expect(within(list).getAllByRole("option")[0]).toHaveAttribute("aria-selected", "true");

    await user.keyboard("{ArrowDown}{Enter}");
    expect(to).toHaveValue("ned@example.test");
    expect(screen.queryByRole("listbox", { name: "To contact suggestions" })).not.toBeInTheDocument();
  });

  test("a click selects a contact", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const to = screen.getByRole("textbox", { name: "To" });
    await user.type(to, "x");

    const list = await screen.findByRole("listbox", { name: "To contact suggestions" });
    await user.click(within(list).getByRole("option", { name: "Ned ned@example.test" }));
    expect(to).toHaveValue("ned@example.test");
  });

  test("Escape closes suggestions", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const to = screen.getByRole("textbox", { name: "To" });
    await user.type(to, "x");
    expect(await screen.findByRole("listbox", { name: "To contact suggestions" })).toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("listbox", { name: "To contact suggestions" })).not.toBeInTheDocument();
    expect(to).toHaveValue("x");
  });

  test("does not suggest an address that is already in that field", () => {
    render(<Harness initialTo="ned@example.test, " />);
    const to = screen.getByRole("textbox", { name: "To" });
    fireEvent.change(to, { target: { value: "ned@example.test, n" } });
    expect(to).toHaveValue("ned@example.test, n");
    expect(screen.queryByRole("option", { name: /Ned/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("listbox", { name: "To contact suggestions" })).not.toBeInTheDocument();
  });
});
