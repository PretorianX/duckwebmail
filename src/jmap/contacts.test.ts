import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createAddressBook,
  createContactCard,
  DEFAULT_ADDRESS_BOOKS,
  deleteContactCard,
  hasJmapContactsCapability,
  JMAP_CONTACTS_CAPABILITY,
  loadContactsData,
  updateContactCard
} from "./contacts";
import type { AuthState } from "../auth/AuthContext";

function makeAuth(withContactsCap = true): AuthState {
  return {
    authHeader: "Basic dGVzdDp0ZXN0",
    accountId: "acc1",
    session: {
      apiUrl: "/jmap",
      downloadUrl: "/jmap/download/{accountId}/{blobId}/{name}",
      uploadUrl: "/jmap/upload/{accountId}",
      accounts: {
        acc1: {
          name: "user@duckmail.com",
          accountCapabilities: withContactsCap ? { [JMAP_CONTACTS_CAPABILITY]: {} } : {}
        }
      },
      capabilities: withContactsCap
        ? { "urn:ietf:params:jmap:core": {}, [JMAP_CONTACTS_CAPABILITY]: {} }
        : { "urn:ietf:params:jmap:core": {} }
    }
  };
}

describe("jmap/contacts", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("detects urn:ietf:params:jmap:contacts capability", () => {
    expect(hasJmapContactsCapability(makeAuth(true).session, "acc1")).toBe(true);
    expect(hasJmapContactsCapability(makeAuth(false).session, "acc1")).toBe(false);
  });

  it("loads AddressBook and JSContact ContactCard entries from JMAP", async () => {
    const auth = makeAuth(true);
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? "{}"));
      const calls = body.methodCalls as Array<[string, Record<string, unknown>, string]>;
      const responses = calls.map(([name, , callId]) => {
        if (name === "AddressBook/get") {
          return [
            "AddressBook/get",
            {
              accountId: "acc1",
              list: [
                { id: "ab1", name: "Personal", isDefault: true, myRights: { mayWrite: true } },
                { id: "ab2", name: "Org", isSubscribed: true, myRights: { mayWrite: false } }
              ]
            },
            callId
          ];
        }
        return [
          "ContactCard/get",
          {
            accountId: "acc1",
            list: [
              {
                id: "card1",
                addressBookIds: { ab1: true },
                kind: "individual",
                name: { full: "Maya Chen" },
                organizations: { o1: { name: "Atelier" } },
                emails: { e1: { address: "maya@atelier.studio", contexts: { work: true }, pref: 1 } },
                phones: { p1: { number: "+1 415 555 0100", contexts: { mobile: true } } },
                notes: { n1: { note: "Met at design conf" } }
              }
            ]
          },
          callId
        ];
      });
      return new Response(JSON.stringify({ methodResponses: responses }), { status: 200 });
    });

    const data = await loadContactsData(auth);
    expect(data.books).toHaveLength(2);
    expect(data.books[1].kind).toBe("subscription");
    expect(data.books[1].writable).toBe(false);
    expect(data.contacts).toHaveLength(1);
    expect(data.contacts[0]).toMatchObject({
      id: "card1",
      bookId: "ab1",
      displayName: "Maya Chen",
      organization: "Atelier",
      notes: "Met at design conf",
      emails: [{ value: "maya@atelier.studio", type: "Work", preferred: true }]
    });
  });

  it("creates, updates, and destroys ContactCard via JMAP ContactCard/set", async () => {
    const auth = makeAuth(true);
    const seenMethods: string[] = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? "{}"));
      const calls = body.methodCalls as Array<[string, Record<string, unknown>, string]>;
      const responses = calls.map(([name, , callId]) => {
        seenMethods.push(name);
        return [
          name,
          {
            accountId: "acc1",
            created: { c1: { id: "srv-card-99" }, b1: { id: "srv-book-2" } },
            updated: { "srv-card-99": null },
            destroyed: ["srv-card-99"]
          },
          callId
        ];
      });
      return new Response(JSON.stringify({ methodResponses: responses }), { status: 200 });
    });

    const created = await createContactCard(auth, "ab1", {
      displayName: "Alex Rivera",
      organization: "Acme",
      emails: [{ value: "alex@acme.io", type: "work", preferred: true }],
      phones: [{ value: "+1 222 333", type: "mobile" }],
      notes: "VIP"
    });
    expect(created.id).toBe("srv-card-99");

    const updated = await updateContactCard(auth, created, {
      displayName: "Alex Rivera-Edited",
      organization: "",
      emails: [{ value: "alex@acme.io", type: "work", preferred: true }],
      phones: [],
      notes: ""
    });
    expect(updated.displayName).toBe("Alex Rivera-Edited");

    await deleteContactCard(auth, created.id);
    const newBook = await createAddressBook(auth, "Vendors");
    expect(newBook.id).toBe("srv-book-2");
    expect(seenMethods).toEqual([
      "ContactCard/set",
      "ContactCard/set",
      "ContactCard/set",
      "AddressBook/set"
    ]);
  });

  it("throws when server rejects ContactCard/set with notCreated", async () => {
    const auth = makeAuth(true);
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? "{}"));
      const callId = body.methodCalls[0][2];
      return new Response(
        JSON.stringify({
          methodResponses: [
            [
              "ContactCard/set",
              {
                accountId: "acc1",
                notCreated: { c1: { type: "invalidProperties", description: "bad email" } }
              },
              callId
            ]
          ]
        }),
        { status: 200 }
      );
    });

    await expect(
      createContactCard(auth, "ab1", {
        displayName: "Bad",
        organization: "",
        emails: [],
        phones: [],
        notes: ""
      })
    ).rejects.toThrow("bad email");
  });

  it("persists to localStorage when JMAP Contacts capability is absent", async () => {
    const auth = makeAuth(false);
    const initial = await loadContactsData(auth);
    expect(initial.books).toEqual(DEFAULT_ADDRESS_BOOKS);
    expect(initial.contacts).toEqual([]);

    const created = await createContactCard(auth, "personal", {
      displayName: "Local Contact",
      organization: "",
      emails: [{ value: "local@duckmail.com", type: "work" }],
      phones: [],
      notes: ""
    });
    const reloaded = await loadContactsData(auth);
    expect(reloaded.contacts).toHaveLength(1);
    expect(reloaded.contacts[0].id).toBe(created.id);
    expect(DEFAULT_ADDRESS_BOOKS[0]?.name).toBe("Main");
  });

  it("renames only the default address book to Main", async () => {
    const auth = makeAuth(true);
    const record = mockAddressBookFetch([
      {
        id: "ab-default",
        name: "Personal",
        isDefault: true,
        myRights: { mayWrite: true }
      },
      {
        id: "ab-work",
        name: "Work",
        myRights: { mayWrite: true }
      },
      {
        id: "ab-sub",
        name: "Contacts",
        isSubscribed: true,
        myRights: { mayWrite: false }
      }
    ]);

    const data = await loadContactsData(auth);

    expect(record.setCalls).toEqual([
      {
        accountId: "acc1",
        update: { "ab-default": { name: "Main" } }
      }
    ]);
    expect(data.books.map((book) => ({ id: book.id, name: book.name }))).toEqual([
      { id: "ab-default", name: "Main" },
      { id: "ab-work", name: "Work" },
      { id: "ab-sub", name: "Contacts" }
    ]);
  });

  it("does not send AddressBook/set when the default book is already Main", async () => {
    const auth = makeAuth(true);
    const record = mockAddressBookFetch([
      {
        id: "ab-default",
        name: "Main",
        isDefault: true,
        myRights: { mayWrite: true }
      },
      {
        id: "ab-personal",
        name: "Personal",
        myRights: { mayWrite: true }
      }
    ]);

    const data = await loadContactsData(auth);

    expect(record.methods).not.toContain("AddressBook/set");
    expect(record.setCalls).toEqual([]);
    expect(data.books.map((book) => book.name)).toEqual(["Main", "Personal"]);
  });

  it.each([
    "Address Book",
    "Address book",
    "Contacts",
    "Personal",
    "Default",
    "Stalwart",
    "user@duckmail.com"
  ])("renames the only writable personal address book named %s", async (bookName) => {
    const auth = makeAuth(true);
    const record = mockAddressBookFetch([
      {
        id: "ab-default",
        name: bookName,
        myRights: { mayWrite: true }
      },
      {
        id: "ab-vendors",
        name: "Vendors",
        myRights: { mayWrite: true }
      }
    ]);

    const data = await loadContactsData(auth);

    expect(record.setCalls).toEqual([
      {
        accountId: "acc1",
        update: { "ab-default": { name: "Main" } }
      }
    ]);
    expect(data.books.find((book) => book.id === "ab-vendors")?.name).toBe("Vendors");
  });

  it("does not rename a user address book or a second stock-named book", async () => {
    const auth = makeAuth(true);
    const soleUserBook = mockAddressBookFetch([
      { id: "ab-work", name: "Work", myRights: { mayWrite: true } }
    ]);
    await loadContactsData(auth);
    expect(soleUserBook.methods).not.toContain("AddressBook/set");

    const twoStockNames = mockAddressBookFetch([
      { id: "ab-a", name: "Personal", myRights: { mayWrite: true } },
      { id: "ab-b", name: "Contacts", myRights: { mayWrite: true } }
    ]);
    const data = await loadContactsData(auth);
    expect(twoStockNames.methods).not.toContain("AddressBook/set");
    expect(data.books.map((book) => book.name)).toEqual(["Personal", "Contacts"]);
  });

  it("does not rename a subscription, even when it is marked default", async () => {
    const auth = makeAuth(true);
    const record = mockAddressBookFetch([
      {
        id: "ab-sub",
        name: "Address Book",
        isDefault: true,
        isSubscribed: true
      },
      {
        id: "ab-own",
        name: "Personal",
        myRights: { mayWrite: true }
      }
    ]);

    const data = await loadContactsData(auth);

    expect(record.methods).not.toContain("AddressBook/set");
    expect(data.books.map((book) => book.name)).toEqual(["Address Book", "Personal"]);
  });
});

function mockAddressBookFetch(list: Array<Record<string, unknown>>): {
  methods: string[];
  setCalls: Array<Record<string, unknown>>;
} {
  const methods: string[] = [];
  const setCalls: Array<Record<string, unknown>> = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
    const body = JSON.parse(String(init?.body ?? "{}"));
    const calls = body.methodCalls as Array<[string, Record<string, unknown>, string]>;
    const responses = calls.map(([name, args, callId]) => {
      methods.push(name);
      if (name === "AddressBook/set") {
        setCalls.push(args);
        return [name, { accountId: "acc1", updated: {} }, callId];
      }
      if (name === "AddressBook/get") {
        return [name, { accountId: "acc1", list }, callId];
      }
      return [name, { accountId: "acc1", list: [] }, callId];
    });
    return new Response(JSON.stringify({ methodResponses: responses }), { status: 200 });
  });
  return { methods, setCalls };
}
