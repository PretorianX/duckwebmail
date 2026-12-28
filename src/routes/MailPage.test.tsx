import type React from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, vi } from "vitest";

import MailPage from "./MailPage";
import { ThemeProvider } from "../theme/ThemeContext";
import { LanguageProvider } from "../i18n/LanguageContext";
import { emailQueryWindow } from "../jmap/email";
import { getQuotas } from "../jmap/quota";
import { clearAllMailboxListStates } from "../jmap/messageListStore";
import { resetMailboxShellWarmupForTests } from "../jmap/mailboxShellWarmup";
import { clearAllStates, recordServerState } from "../jmap/stateTracker";

type RealtimeBatch = {
  accountId: string;
  dirtyTypes: Set<string>;
  states: Record<string, string>;
  source: "ws";
};

const virtualList = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const omitted = new Set<number>();
  return {
    onScroll: undefined as undefined | ((args: { scrollOffset: number }) => void),
    scrollToItem: vi.fn(),
    resetAfterIndex: vi.fn(),
    omitAll() {
      omitted.add(-1);
      for (const listener of listeners) listener();
    },
    isOmitted(index: number) {
      return omitted.has(-1) || omitted.has(index);
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    clearOmit() {
      omitted.clear();
    }
  };
});

const emailFixture = vi.hoisted(() => ({
  queryAdded: [] as Array<{ id: string; position: number }>,
  extraById: {} as Record<string, {
    id: string;
    blobId: string;
    subject: string;
    from: Array<{ email: string; name: string }>;
    to: Array<{ email: string; name: string }>;
    receivedAt: string;
    preview: string;
    keywords: Record<string, boolean>;
    hasAttachment: boolean;
  }>
}));

const realtimeHarness = vi.hoisted(() => {
  const subscribers: Array<{ types: string[]; handler: { current: (batch: RealtimeBatch) => void } }> = [];
  const listeners = new Set<() => void>();
  return {
    status: "connected",
    subscribers,
    listeners,
    publishLocalMutation: vi.fn(),
    setStatus(next: string) {
      this.status = next;
      for (const listener of listeners) listener();
    },
    emit(types: string[]) {
      const batch: RealtimeBatch = {
        accountId: "acc1",
        dirtyTypes: new Set(types),
        states: {},
        source: "ws"
      };
      for (const subscriber of subscribers) {
        if (!types.some((typeName) => subscriber.types.includes(typeName))) continue;
        subscriber.handler.current(batch);
      }
    }
  };
});

// Virtualization makes DOM assertions brittle in unit tests; mock react-window to render all items.
vi.mock("react-window", async () => {
  const React = await import("react");
  const List = React.forwardRef(function VariableSizeList(
    props: {
      itemCount: number;
      onScroll?: (args: { scrollOffset: number }) => void;
      itemData: unknown;
      children: (args: { data: unknown; index: number; style: React.CSSProperties }) => React.ReactNode;
    },
    ref: React.ForwardedRef<{ resetAfterIndex: (index: number) => void; scrollToItem: (index: number, align: string) => void }>
  ) {
    const [, redraw] = React.useState(0);
    React.useEffect(() => virtualList.subscribe(() => redraw((value) => value + 1)), []);
    virtualList.onScroll = props.onScroll;
    React.useImperativeHandle(ref, () => ({
      resetAfterIndex: virtualList.resetAfterIndex,
      scrollToItem: virtualList.scrollToItem
    }), []);
    return (
      <div>
        {Array.from({ length: props.itemCount }).map((_, index) => (
          virtualList.isOmitted(index) ? null : (
            <div key={index}>{props.children({ data: props.itemData, index, style: {} })}</div>
          )
        ))}
      </div>
    );
  });
  return { VariableSizeList: List };
});

vi.mock("../realtime/RealtimeContext", async () => {
  const React = await import("react");
  return {
    useRealtime: () => ({
      status: realtimeHarness.status,
      subscribe: () => () => {},
      publishLocalMutation: realtimeHarness.publishLocalMutation,
      subscribeLocalMutation: () => () => {}
    }),
    useRealtimeStatus: () => {
      const [, bump] = React.useState(0);
      React.useEffect(() => {
        const listener = () => bump((value) => value + 1);
        realtimeHarness.listeners.add(listener);
        return () => {
          realtimeHarness.listeners.delete(listener);
        };
      }, []);
      return realtimeHarness.status;
    },
    useRealtimeSubscription: (types: string[], handler: (batch: RealtimeBatch) => void) => {
      const handlerRef = React.useRef(handler);
      handlerRef.current = handler;
      const typesKey = types.join("\0");
      React.useEffect(() => {
        const entry = { types: typesKey.length === 0 ? [] : typesKey.split("\0"), handler: handlerRef };
        realtimeHarness.subscribers.push(entry);
        return () => {
          const index = realtimeHarness.subscribers.indexOf(entry);
          if (index >= 0) realtimeHarness.subscribers.splice(index, 1);
        };
      }, [typesKey]);
    }
  };
});

vi.mock("../auth/AuthContext", () => {
  const activeAuth = {
    authHeader: "Basic " + btoa("test@example.com:pw"),
    accountId: "acc1",
    session: {
      apiUrl: "/jmap",
      downloadUrl: "/jmap/download/{accountId}/{blobId}/{name}?type={type}",
      uploadUrl: "/jmap/upload/{accountId}",
      accounts: { acc1: { name: "acc1" } },
      capabilities: {},
      state: "s1"
    }
  };
  const profile = { id: "personal", name: "Personal", givenName: "Ada", familyName: "Lovelace" };
  return {
    AuthProvider: ({ children }: { children: unknown }) => children,
    useAuth: () => ({
      profiles: [profile],
      activeProfileId: profile.id,
      activeProfile: profile,
      setActiveProfileId: vi.fn(),
      authByProfile: { [profile.id]: activeAuth },
      activeAuth,
      rehydrating: false,
      signIn: vi.fn(async () => {}),
      signOut: vi.fn()
    })
  };
});

vi.mock("../jmap/mailbox", () => ({
  getMailboxes: vi.fn(async () => ({
    mailboxes: [
      { id: "inbox", name: "Inbox", role: "inbox", totalEmails: 2, unreadEmails: 1 },
      { id: "archive", name: "Archive", role: "archive", totalEmails: 0, unreadEmails: 0 },
      { id: "trash", name: "Deleted Items", role: "trash", totalEmails: 0, unreadEmails: 0 }
    ]
  })),
  mailboxChanges: vi.fn(async () => ({
    oldState: "mbx-1",
    newState: "mbx-2",
    hasMoreChanges: false,
    created: [],
    updated: [],
    destroyed: [],
    updatedProperties: null,
    changedMailboxes: []
  })),
  createMailbox: vi.fn(async () => ({ ok: true, id: "new" })),
  deleteMailbox: vi.fn(async () => ({ ok: true })),
  moveMailbox: vi.fn(async () => ({ ok: true })),
  renameMailbox: vi.fn(async () => ({ ok: true }))
}));

vi.mock("../jmap/quota", () => ({
  getQuotas: vi.fn(async () => ({ quotas: [] })),
  formatQuotaBytes: (n: number) => `${n} B`
}));

vi.mock("../jmap/compose", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../jmap/compose")>();
  return {
    ...actual,
    getDraftsMailboxId: vi.fn(async () => "drafts"),
    getOrCreateIdentity: vi.fn(async () => ({ id: "ident1" })),
    sendEmailSubmission: vi.fn(async () => ({})),
    upsertDraftEmail: vi.fn(async () => ({ emailId: "draft1" }))
  };
});

vi.mock("../jmap/email", () => {
  let emails = [
    {
      id: "m1",
      blobId: "b1",
      subject: "Welcome",
      from: [{ email: "from@example.com", name: "From" }],
      to: [{ email: "to@example.com", name: "To" }],
      receivedAt: new Date("2025-01-01T00:00:00Z").toISOString(),
      preview: "Hello",
      keywords: {},
      hasAttachment: false
    },
    {
      id: "m2",
      blobId: "b2",
      subject: "Invoice #1234",
      from: [{ email: "billing@example.com", name: "Billing" }],
      to: [{ email: "to@example.com", name: "To" }],
      receivedAt: new Date("2025-01-02T00:00:00Z").toISOString(),
      preview: "Invoice",
      keywords: { $seen: true },
      hasAttachment: false
    }
  ];
  const setKeyword = (emailId: string, key: string, value: boolean | null) => {
    emails = emails.map((e) => {
      if (e.id !== emailId) return e;
      const next = { ...e, keywords: { ...(e.keywords ?? {}) } as Record<string, boolean> };
      if (value === null) {
        delete (next.keywords as Record<string, boolean>)[key];
      } else {
        (next.keywords as Record<string, boolean>)[key] = value;
      }
      return next;
    });
  };
  return {
    // New incremental pagination helpers used by PaginationController
    emailQueryWindow: vi.fn(
      async ({ position, limit }: { position: number; limit: number }) => ({
        ids: emails.slice(position, position + limit).map((e) => e.id),
        queryState: "q1",
        total: emails.length,
        canCalculateChanges: true
      })
    ),
    emailGetSummariesByIds: vi.fn(async ({ ids }: { ids: string[] }) => {
      const known = emails.filter((email) => ids.includes(email.id));
      const seen = new Set(known.map((email) => email.id));
      const extras = ids
        .filter((id) => !seen.has(id))
        .map((id) => emailFixture.extraById[id])
        .filter((item): item is NonNullable<typeof item> => Boolean(item));
      return [...known, ...extras];
    }),
    emailQueryChanges: vi.fn(async () => {
      const added = emailFixture.queryAdded.splice(0, emailFixture.queryAdded.length);
      return { newQueryState: "q2", added, removed: [], total: emails.length + added.length };
    }),

    clearEmailListCacheForAccount: vi.fn(),
    destroyEmail: vi.fn(async ({ emailId }: { emailId: string }) => {
      emails = emails.filter((e) => e.id !== emailId);
      return true;
    }),
    formatAddressList: (value: Array<{ name?: string | null; email: string }> | undefined) =>
      (value ?? []).map((a) => (a.name ? `${a.name} <${a.email}>` : a.email)).join(", "),
    formatSenderForList: (value: Array<{ name?: string | null; email: string }> | undefined) => {
      const first = (value ?? [])[0];
      if (!first) return "";
      const name = (first.name ?? "").trim();
      const email = (first.email ?? "").trim();
      if (name) return name.replace(/^["']|["']$/g, "").trim();
      return email;
    },
    getEmailBody: vi.fn(async ({ emailId }: { emailId: string }) => ({
      html: `<p>Body for ${emailId}</p>`,
      text: `Body for ${emailId}`
    })),
    isStarred: (keywords: Record<string, boolean> | undefined) => !!keywords?.["$flagged"],
    isUnread: (keywords: Record<string, boolean> | undefined) => !(keywords && keywords["$seen"] === true),
    listEmailSummariesInMailbox: vi.fn(async () => ({ emails, total: emails.length, queryState: "q1" })),
    markEmailAsRead: vi.fn(async ({ emailId }: { emailId: string }) => {
      setKeyword(emailId, "$seen", true);
      return true;
    }),
    markEmailAsUnread: vi.fn(async ({ emailId }: { emailId: string }) => {
      setKeyword(emailId, "$seen", null);
      return true;
    }),
    moveEmailToMailbox: vi.fn(async () => {}),
    setEmailStarred: vi.fn(async ({ emailId, starred }: { emailId: string; starred: boolean }) => {
      setKeyword(emailId, "$flagged", starred ? true : null);
      return true;
    }),
    type: {}
  };
});

function renderMailPage() {
  // The message list is virtualized; increase viewport height so multiple expanded rows stay mounted in tests.
  Object.defineProperty(window, "innerHeight", { value: 5000, configurable: true });
  window.dispatchEvent(new Event("resize"));
  return render(
    <MemoryRouter initialEntries={["/mail"]}>
      <ThemeProvider>
        <LanguageProvider>
          <MailPage />
        </LanguageProvider>
      </ThemeProvider>
    </MemoryRouter>
  );
}

describe("MailPage", () => {
  test("marks closed message readers inert", async () => {
    renderMailPage();
    await screen.findByRole("button", { name: /open welcome/i });
    const closedReader = document.getElementById("message-body-m2");
    expect(closedReader).not.toBeNull();
    expect(closedReader).toHaveAttribute("inert");
    fireEvent.click(screen.getByRole("button", { name: /open welcome/i }));
    expect(document.getElementById("message-body-m1")).not.toHaveAttribute("inert");
  });

  test("shows the signed-in email in the header", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(window.navigator, "clipboard", {
      configurable: true,
      value: { writeText }
    });
    renderMailPage();
    const chip = await screen.findByTestId("webmail-account-email");
    expect(chip).toHaveTextContent("test@example.com");
    await user.click(chip);
    expect(writeText).toHaveBeenCalledWith("test@example.com");
  });

  beforeEach(() => {
    clearAllMailboxListStates();
    clearAllStates();
    resetMailboxShellWarmupForTests();
    emailFixture.queryAdded = [];
    emailFixture.extraById = {};
    realtimeHarness.status = "connected";
    realtimeHarness.subscribers.splice(0, realtimeHarness.subscribers.length);
    realtimeHarness.publishLocalMutation.mockClear();
    virtualList.scrollToItem.mockClear();
    virtualList.resetAfterIndex.mockClear();
    virtualList.onScroll = undefined;
    virtualList.clearOmit();
    vi.useRealTimers();
  });

  test("exposes the storage quota as a meter for schemes that show it in the sidebar", async () => {
    vi.mocked(getQuotas).mockResolvedValueOnce({
      quotas: [{ id: "q1", resourceType: "octets", used: 250, hardLimit: 1000 }]
    } as Awaited<ReturnType<typeof getQuotas>>);
    renderMailPage();

    // Hidden by CSS unless the active scheme turns the sidebar meter on.
    const meter = await screen.findByRole("progressbar", { hidden: true });
    expect(meter).toHaveAttribute("aria-valuenow", "25");
    expect(meter).toHaveAccessibleName("Space used: 250 B / 1000 B");
  });

  test("renders no storage meter when the mailbox has no hard limit", async () => {
    vi.mocked(getQuotas).mockResolvedValueOnce({
      quotas: [{ id: "q1", resourceType: "octets", used: 250 }]
    } as Awaited<ReturnType<typeof getQuotas>>);
    renderMailPage();

    await screen.findByRole("button", { name: /open welcome/i });
    expect(await screen.findByText("Space used: 250 B / unlimited")).toBeInTheDocument();
    expect(screen.queryByRole("progressbar", { hidden: true })).not.toBeInTheDocument();
  });

  test("allows expanding multiple messages at the same time", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    renderMailPage();

    const welcome = await screen.findByRole("button", { name: /open welcome/i });
    const invoice = await screen.findByRole("button", { name: /open invoice #1234/i });

    await user.click(welcome);
    await user.click(invoice);

    expect(screen.getByRole("region", { name: /message welcome/i })).toBeVisible();
    expect(screen.getByRole("region", { name: /message invoice #1234/i })).toBeVisible();
  });

  test("preloads message bodies in the background without opening", async () => {
    const email = await import("../jmap/email");
    renderMailPage();

    await screen.findByRole("button", { name: /open welcome/i });
    await vi.waitFor(() => {
      expect(vi.mocked(email.getEmailBody)).toHaveBeenCalled();
    });
    expect(vi.mocked(email.getEmailBody).mock.calls.some((c) => c[0]?.emailId === "m1")).toBe(true);
  });

  test("keeps message body mounted even when collapsed (cached)", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    renderMailPage();

    const welcomeRegion = await screen.findByTestId("message-body-m1");
    const invoiceRegion = await screen.findByTestId("message-body-m2");
    expect(welcomeRegion).toBeInTheDocument();
    expect(invoiceRegion).toBeInTheDocument();
    expect(welcomeRegion).not.toBeVisible();

    const welcome = await screen.findByRole("button", { name: /open welcome/i });
    await user.click(welcome);
    expect(welcomeRegion).toBeVisible();

    await new Promise((r) => setTimeout(r, 250));
    await user.click(welcome);
    expect(welcomeRegion).not.toBeVisible();
    expect(welcomeRegion).toBeInTheDocument();
  });

  test("supports row actions: star, read/unread, delete", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    const email = await import("../jmap/email");
    renderMailPage();

    const welcomeRow = await screen.findByRole("button", { name: /open welcome/i });
    await user.hover(welcomeRow);
    fireEvent.click(within(welcomeRow).getByRole("button", { name: /more actions welcome/i }));
    const dialog = await screen.findByRole("dialog", { name: /message actions/i });
    const menu = within(dialog);
    expect(menu.getByRole("button", { name: /^reply$/i })).toBeInTheDocument();
    expect(menu.getByRole("button", { name: /^forward$/i })).toBeInTheDocument();
    expect(menu.getByRole("button", { name: /filter messages like this/i })).toBeInTheDocument();
    expect(menu.getByRole("button", { name: /^(unstar|star)$/i })).toBeInTheDocument();
    expect(menu.getByRole("button", { name: /mark (read|unread)/i })).toBeInTheDocument();
    expect(menu.getByRole("button", { name: /download source/i })).toBeInTheDocument();
    expect(menu.getByRole("button", { name: /^delete$/i })).toBeInTheDocument();

    await user.click(menu.getByRole("button", { name: /^delete$/i }));
    await vi.waitFor(() => {
      expect(vi.mocked(email.moveEmailToMailbox)).toHaveBeenCalledWith(
        expect.objectContaining({
          emailId: "m1",
          fromMailboxId: "inbox",
          toMailboxId: "trash"
        })
      );
    });
    expect(vi.mocked(email.destroyEmail)).not.toHaveBeenCalled();
  });

  test("reply and forward open compose with prefilled subject", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    renderMailPage();

    const invoiceRow = await screen.findByRole("button", { name: /open invoice #1234/i });
    await user.hover(invoiceRow);
    const invoice = within(invoiceRow);

    await user.click(invoice.getByRole("button", { name: /more actions invoice #1234/i }));
    await user.click(screen.getByRole("button", { name: /^reply$/i }));
    const replyDialog = screen.getByRole("dialog", { name: /compose email/i });
    expect(replyDialog).toBeVisible();
    expect(within(replyDialog).getByLabelText(/^subject$/i)).toHaveValue("Re: Invoice #1234");
    expect(within(replyDialog).getByLabelText(/^to$/i)).toHaveValue("billing@example.com");

    // Close dialog and open again via forward.
    await user.click(screen.getByRole("button", { name: /cancel/i }));
    await user.click(screen.getByRole("button", { name: /discard/i }));
    await user.hover(invoiceRow);
    await user.click(invoice.getByRole("button", { name: /more actions invoice #1234/i }));
    await user.click(screen.getByRole("button", { name: /^forward$/i }));
    const forwardDialog = screen.getByRole("dialog", { name: /compose email/i });
    expect(forwardDialog).toBeVisible();
    expect(within(forwardDialog).getByLabelText(/^subject$/i)).toHaveValue("Fwd: Invoice #1234");
  });

  test("expanded message shows To line; source download is in actions menu", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    renderMailPage();

    const welcomeRow = await screen.findByRole("button", { name: /open welcome/i });
    await user.click(welcomeRow);

    expect(screen.getAllByText(/to:/i).length).toBeGreaterThan(0);

    // Source download lives in the row actions sheet (not in the expanded header).
    await user.hover(welcomeRow);
    await user.click(within(welcomeRow).getByRole("button", { name: /more actions welcome/i }));
    expect(screen.getByRole("button", { name: /download source/i })).toBeInTheDocument();
  });

  test("shows blur+loader overlay while switching folders", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    renderMailPage();

    // Wait for initial list to render.
    await screen.findByRole("button", { name: /open welcome/i });

    // Make the next folder query slow so we can observe the overlay.
    let resolveQuery: ((value: { ids: string[]; queryState: string; total: number; canCalculateChanges: boolean }) => void) | null = null;
    const deferred = new Promise<{ ids: string[]; queryState: string; total: number; canCalculateChanges: boolean }>((resolve) => {
      resolveQuery = resolve;
    });

    vi.mocked(emailQueryWindow).mockImplementationOnce(async () => deferred);

    // Switch folder.
    const archive = await screen.findByRole("treeitem", { name: /archive/i });
    await user.click(archive);

    // Overlay should appear immediately (while query is pending).
    expect(screen.getByText(/loading emails/i)).toBeInTheDocument();

    // Resolve query; overlay should disappear.
    // The old rows stay mounted, so the welcome button is not a signal that loading ended.
    resolveQuery?.({ ids: ["m1", "m2"], queryState: "q2", total: 2, canCalculateChanges: true });
    expect(resolveQuery).not.toBeNull();

    await waitFor(() => {
      expect(screen.queryByText(/loading emails/i)).not.toBeInTheDocument();
    });
  });

  test("renders shared ModuleShell with Filters button and navigates to /filters from message actions", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    render(
      <MemoryRouter initialEntries={["/mail"]}>
        <ThemeProvider>
          <LanguageProvider>
            <Routes>
              <Route path="/mail" element={<MailPage />} />
              <Route path="/filters" element={<div>filters destination</div>} />
            </Routes>
          </LanguageProvider>
        </ThemeProvider>
      </MemoryRouter>
    );

    expect(screen.getByRole("button", { name: "Mail" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("button", { name: "Filters" })).toBeInTheDocument();

    const invoiceRow = await screen.findByRole("button", { name: /open invoice #1234/i });
    await user.hover(invoiceRow);
    await user.click(within(invoiceRow).getByRole("button", { name: /more actions invoice #1234/i }));
    await user.click(screen.getByRole("button", { name: /filter messages like this/i }));

    expect(await screen.findByText("filters destination")).toBeInTheDocument();
  });

  test("opens prefilled Compose dialog when navigated with state.composeDraft", async () => {
    render(
      <MemoryRouter
        initialEntries={[
          {
            pathname: "/mail",
            state: { composeDraft: { to: "maya@atelier.studio", subject: "Hello" } }
          }
        ]}
      >
        <ThemeProvider>
          <LanguageProvider>
            <MailPage />
          </LanguageProvider>
        </ThemeProvider>
      </MemoryRouter>
    );

    const dialog = await screen.findByRole("dialog", { name: /compose email/i });
    expect(within(dialog).getByLabelText(/^to$/i)).toHaveValue("maya@atelier.studio");
    expect(within(dialog).getByLabelText(/^subject$/i)).toHaveValue("Hello");
    expect(within(dialog).getByText("Ada Lovelace")).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/^from$/i)).toHaveValue("test@example.com");
  });

  test("patches mailbox unread counts from Mailbox/changes without the folder spinner", async () => {
    const mailbox = await import("../jmap/mailbox");
    renderMailPage();
    await screen.findAllByText("Inbox");
    expect(screen.queryByText(/loading folders/i)).not.toBeInTheDocument();

    recordServerState("/jmap", "acc1", "Mailbox", "mbx-1");
    vi.mocked(mailbox.mailboxChanges).mockResolvedValueOnce({
      oldState: "mbx-1",
      newState: "mbx-2",
      hasMoreChanges: false,
      created: [],
      updated: ["inbox"],
      destroyed: [],
      updatedProperties: ["unreadEmails"],
      changedMailboxes: [
        { id: "inbox", name: "Inbox", role: "inbox", totalEmails: 4, unreadEmails: 7 }
      ]
    });
    const callsBefore = vi.mocked(mailbox.getMailboxes).mock.calls.length;

    realtimeHarness.emit(["Mailbox"]);

    expect(screen.queryByText(/loading folders/i)).not.toBeInTheDocument();
    expect(await screen.findByText("7")).toBeInTheDocument();
    expect(screen.getAllByText("Inbox").length).toBeGreaterThan(0);
    expect(vi.mocked(mailbox.getMailboxes).mock.calls.length).toBe(callsBefore);
    expect(vi.mocked(mailbox.mailboxChanges)).toHaveBeenCalled();
  });

  test("a silent mailbox reload keeps the folder tree mounted when delta state is missing", async () => {
    const mailbox = await import("../jmap/mailbox");
    renderMailPage();
    await screen.findAllByText("Inbox");

    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.mocked(mailbox.getMailboxes).mockImplementationOnce(async () => {
      await gate;
      return {
        mailboxes: [
          { id: "inbox", name: "Inbox", role: "inbox", totalEmails: 3, unreadEmails: 4 },
          { id: "archive", name: "Archive", role: "archive", totalEmails: 0, unreadEmails: 0 },
          { id: "trash", name: "Deleted Items", role: "trash", totalEmails: 0, unreadEmails: 0 }
        ]
      };
    });

    realtimeHarness.emit(["Mailbox"]);
    expect(screen.queryByText(/loading folders/i)).not.toBeInTheDocument();
    expect(screen.getAllByText("Inbox").length).toBeGreaterThan(0);

    release?.();
    expect(await screen.findByText("4")).toBeInTheDocument();
  });

  test("auto-inserts a new message at the top and resets virtual row heights", async () => {
    renderMailPage();
    await screen.findByRole("button", { name: /open welcome/i });
    virtualList.resetAfterIndex.mockClear();

    emailFixture.extraById.m3 = {
      id: "m3",
      blobId: "b3",
      subject: "Fresh mail",
      from: [{ email: "ada@example.com", name: "Ada" }],
      to: [{ email: "to@example.com", name: "To" }],
      receivedAt: new Date("2025-01-03T00:00:00Z").toISOString(),
      preview: "Arrived",
      keywords: {},
      hasAttachment: false
    };
    emailFixture.queryAdded.push({ id: "m3", position: 0 });
    realtimeHarness.emit(["Email"]);

    expect(await screen.findByRole("button", { name: /open fresh mail/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /new message/i })).not.toBeInTheDocument();
    expect(virtualList.resetAfterIndex).toHaveBeenCalledWith(0);
  });

  test("keeps pending mail behind the banner until click, then anchors the previous row", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    renderMailPage();
    await screen.findByRole("button", { name: /open welcome/i });
    expect(virtualList.onScroll).toEqual(expect.any(Function));
    virtualList.onScroll?.({ scrollOffset: 120 });

    emailFixture.extraById.m3 = {
      id: "m3",
      blobId: "b3",
      subject: "Fresh mail",
      from: [{ email: "ada@example.com", name: "Ada" }],
      to: [{ email: "to@example.com", name: "To" }],
      receivedAt: new Date("2025-01-03T00:00:00Z").toISOString(),
      preview: "Arrived",
      keywords: {},
      hasAttachment: false
    };
    emailFixture.queryAdded.push({ id: "m3", position: 0 });
    realtimeHarness.emit(["Email"]);

    const banner = await screen.findByRole("button", { name: /1 new message/i });
    expect(screen.queryByRole("button", { name: /open fresh mail/i })).not.toBeInTheDocument();

    virtualList.scrollToItem.mockClear();
    virtualList.resetAfterIndex.mockClear();
    await user.click(banner);

    expect(virtualList.resetAfterIndex).toHaveBeenCalledWith(0);
    expect(virtualList.scrollToItem).toHaveBeenCalledWith(1, "start");
    expect(await screen.findByRole("button", { name: /open fresh mail/i })).toBeInTheDocument();

    // A mount-time reload used to replace the list about 250ms later.
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(screen.getByRole("button", { name: /open fresh mail/i })).toBeInTheDocument();
  });

  test("shows Offline only after the connection stays offline for 5 seconds", async () => {
    vi.useFakeTimers();
    realtimeHarness.setStatus("offline");
    renderMailPage();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(4_999);
    });
    expect(screen.queryByText("Offline")).not.toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(screen.getByText("Offline")).toBeInTheDocument();

    await act(async () => {
      realtimeHarness.setStatus("connected");
    });
    expect(screen.queryByText("Offline")).not.toBeInTheDocument();
  });

  test("shows Reconnecting after 5 seconds and hides it when the link returns", async () => {
    vi.useFakeTimers();
    renderMailPage();
    await act(async () => {
      realtimeHarness.setStatus("reconnecting");
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(4_999);
    });
    expect(screen.queryByText("Reconnecting…")).not.toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(screen.getByText("Reconnecting…")).toBeInTheDocument();

    await act(async () => {
      realtimeHarness.setStatus("connected");
    });
    expect(screen.queryByText("Reconnecting…")).not.toBeInTheDocument();
  });

  test("a quota push updates storage without the footer loading label", async () => {
    const quota = await import("../jmap/quota");
    renderMailPage();
    expect(await screen.findByText("Quota not configured")).toBeInTheDocument();

    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.mocked(quota.getQuotas).mockImplementationOnce(async () => {
      await gate;
      return { quotas: [{ id: "q1", resourceType: "octets", used: 10, hardLimit: 100 }] };
    });

    realtimeHarness.emit(["Quota"]);
    const footer = document.querySelector("footer");
    expect(footer).not.toBeNull();
    expect(within(footer as HTMLElement).queryByText("Loading…")).not.toBeInTheDocument();
    expect(within(footer as HTMLElement).getByText("Quota not configured")).toBeInTheDocument();

    release?.();
    expect(await within(footer as HTMLElement).findByText("Space used: 10 B / 100 B")).toBeInTheDocument();
  });

  test("desktop folder actions use the anchored menu without selecting the folder", async () => {
    const original = window.matchMedia;
    window.matchMedia = query => ({ ...original(query), matches: query === "(min-width: 881px)" });
    try {
      renderMailPage();
      const trigger = await screen.findByRole("button", { name: "Folder actions Inbox" });
      fireEvent.click(trigger);
      const menu = screen.getByRole("menu", { name: "Folder actions" });
      expect(within(menu).getAllByRole("menuitem")).toHaveLength(2);
      expect(within(menu).getByRole("menuitem", { name: "New subfolder" })).toHaveFocus();
      expect(screen.queryByRole("dialog", { name: "Folder actions" })).toBeNull();
      fireEvent.keyDown(menu, { key: "Escape" });
      expect(trigger).toHaveFocus();
      fireEvent.click(trigger);
      fireEvent.click(screen.getByRole("menuitem", { name: "New folder (root)" }));
      expect(screen.queryByRole("menu")).toBeNull();
      expect(screen.getByRole("dialog")).toBeInTheDocument();
    } finally {
      window.matchMedia = original;
    }
  });

  test("desktop custom folder actions respect child folders", async () => {
    const original = window.matchMedia;
    window.matchMedia = query => ({ ...original(query), matches: query === "(min-width: 881px)" });
    try {
      const { getMailboxes } = await import("../jmap/mailbox");
      vi.mocked(getMailboxes).mockResolvedValueOnce({
        mailboxes: [
          { id: "inbox", name: "Inbox", role: "inbox", totalEmails: 2, unreadEmails: 1 },
          { id: "work", name: "Work", role: null, totalEmails: 0, unreadEmails: 0 },
          { id: "child", name: "Child", parentId: "work", role: null, totalEmails: 0, unreadEmails: 0 }
        ]
      } as Awaited<ReturnType<typeof getMailboxes>>);
      renderMailPage();
      const trigger = await screen.findByRole("button", { name: "Folder actions Work" });
      fireEvent.click(trigger);
      expect(screen.getByRole("menuitem", { name: "Delete" })).toBeDisabled();
      fireEvent.keyDown(screen.getByRole("menu"), { key: "End" });
      expect(screen.getByRole("menuitem", { name: "Rename" })).toHaveFocus();
      fireEvent.pointerDown(document.body);
      expect(screen.queryByRole("menu")).toBeNull();
    } finally {
      window.matchMedia = original;
    }
  });

  test("narrow screens retain the folder sheet", async () => {
    renderMailPage();
    fireEvent.click(await screen.findByRole("button", { name: "Folder actions Inbox" }));
    expect(screen.getByRole("dialog", { name: "Folder actions" })).toBeInTheDocument();
    expect(screen.queryByRole("menu")).toBeNull();
  });

  test("desktop actions open above the last row, support keys and leave the message collapsed", async () => {
    const media = window.matchMedia;
    window.matchMedia = (query) => ({ ...media(query), matches: query === "(min-width: 881px)" });
    try {
      renderMailPage();
      const row = await screen.findByRole("button", { name: /open welcome/i });
      const trigger = within(row).getByRole("button", { name: /more actions welcome/i });
      trigger.getBoundingClientRect = () => ({ top: 4990, bottom: 5022, right: 900 }) as DOMRect;
      fireEvent.click(trigger);
      const menu = await screen.findByRole("menu", { name: /message actions/i });
      expect(parseFloat(menu.style.top)).toBeLessThan(4990);
      expect(within(menu).getByRole("menuitem", { name: "Reply" })).toHaveFocus();
      fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
      expect(within(menu).getByRole("menuitem", { name: "Forward" })).toHaveFocus();
      fireEvent.keyDown(document.activeElement!, { key: "Escape" });
      expect(trigger).toHaveFocus();
      expect(row).toHaveAttribute("aria-expanded", "false");
      fireEvent.click(trigger);
      fireEvent.pointerDown(document.body);
      expect(screen.queryByRole("menu", { name: /message actions/i })).toBeNull();
    } finally {
      window.matchMedia = media;
    }
  });

  test("keeps focus mode when the list row leaves the window", async () => {
    renderMailPage();
    fireEvent.click(await screen.findByRole("button", { name: /open welcome/i }));
    fireEvent.click(screen.getByRole("button", { name: "Enter focus" }));
    expect(screen.getByRole("button", { name: "Exit focus" })).toBeInTheDocument();
    act(() => {
      virtualList.omitAll();
    });
    const exit = screen.getByRole("button", { name: "Exit focus" });
    fireEvent.keyDown(exit, { key: "Escape" });
    expect(screen.queryByRole("button", { name: "Exit focus" })).toBeNull();
    expect(document.querySelector("[inert]")).toBeNull();
  });

  test("returns from Focus to the inline reader and restores the scroll position", async () => {
    renderMailPage();
    const row = await screen.findByRole("button", { name: /open welcome/i });
    fireEvent.click(row);
    const reader = () => screen.getByRole("group", { name: /message welcome/i });
    reader().scrollTop = 160;
    fireEvent.scroll(reader());
    fireEvent.click(screen.getByRole("button", { name: "Enter focus" }));
    const exit = screen.getByRole("button", { name: "Exit focus" });
    expect(exit).toHaveFocus();
    expect(reader().scrollTop).toBe(160);
    fireEvent.keyDown(exit, { key: "Escape" });
    expect(screen.getByRole("button", { name: "Enter focus" })).toHaveFocus();
    const openRow = () => screen.getByRole("button", { name: /open welcome/i });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 220));
    });
    fireEvent.click(openRow());
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 220));
    });
    fireEvent.click(openRow());
    expect(reader().scrollTop).toBe(160);
    fireEvent.click(screen.getByRole("button", { name: "Reply" }));
    expect(await screen.findByRole("dialog", { name: /compose email/i })).toBeVisible();
  });

  test("shows three of twelve files and returns to the previous paragraph", async () => {
    const email = await import("../jmap/email");
    vi.mocked(email.getEmailBody).mockResolvedValue({
      text: "Newsletter",
      bodyStructure: { type: "multipart/mixed", subParts: Array.from({ length: 12 }, (_, i) => ({
        partId: String(i + 1), blobId: "file" + i, type: "application/pdf", name: "file" + i + ".pdf",
        disposition: "attachment", size: 200
      })) }
    });
    renderMailPage();
    fireEvent.click(await screen.findByRole("button", { name: /open welcome/i }));
    const toggle = () => screen.getByRole("button", { name: /toggle attachments welcome/i });
    await screen.findByRole("button", { name: /toggle attachments welcome/i });
    const pane = () => screen.getByRole("group", { name: /message welcome/i });
    pane().scrollTop = 250;
    fireEvent.scroll(pane());
    fireEvent.click(toggle());
    expect(pane().scrollTop).toBe(0);
    const files = () => screen.getAllByRole("button", { name: /attachment actions file/i });
    expect(files()).toHaveLength(3);
    fireEvent.click(screen.getByRole("button", { name: "Show 9 more" }));
    expect(files()).toHaveLength(12);
    fireEvent.click(toggle());
    expect(pane().scrollTop).toBe(250);
  });

  test.each(["duck", "duck2", "paper", "mono", "pure-email"])(
    "%s keeps its scheme while using the shared desktop menu and reader",
    async (scheme) => {
      const media = window.matchMedia;
      const saved = localStorage.getItem("duckwebmail:themeScheme");
      window.matchMedia = (query) => ({ ...media(query), matches: query === "(min-width: 881px)" });
      localStorage.setItem("duckwebmail:themeScheme", scheme);
      try {
        renderMailPage();
        const row = await screen.findByRole("button", { name: /open welcome/i });
        expect(document.body.dataset.scheme).toBe(scheme);
        fireEvent.click(within(row).getByRole("button", { name: /more actions welcome/i }));
        const menu = screen.getByRole("menu", { name: /message actions/i });
        fireEvent.keyDown(menu, { key: "Escape" });
        fireEvent.click(row);
        fireEvent.click(screen.getByRole("button", { name: "Enter focus" }));
        expect(screen.getByRole("button", { name: "Reply" })).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Exit focus" })).toHaveFocus();
        expect(document.body.dataset.scheme).toBe(scheme);
      } finally {
        window.matchMedia = media;
        if (saved === null) localStorage.removeItem("duckwebmail:themeScheme");
        else localStorage.setItem("duckwebmail:themeScheme", saved);
      }
    }
  );
});
