import type {
  AddressBookSidebarItem,
  ContactFormValue,
  ContactRef,
  ContactValue
} from "@pretorianx/mailduck-design-system";
import type { AuthState } from "../auth/AuthContext";
import { findResponse, generateCallId, isErrorResponse, jmapRequest } from "./client";
import { DEFAULT_COLLECTION_NAME, defaultCollectionRenameId } from "./defaultCollectionName";
import type { JmapSession } from "./normalizeSession";

export const JMAP_CORE_CAPABILITY = "urn:ietf:params:jmap:core";
export const JMAP_CONTACTS_CAPABILITY = "urn:ietf:params:jmap:contacts";

const LOCAL_STORAGE_PREFIX = "duckwebmail:contacts:";

export interface ContactsStoreState {
  books: AddressBookSidebarItem[];
  contacts: ContactRef[];
}

export const DEFAULT_ADDRESS_BOOKS: AddressBookSidebarItem[] = [
  {
    id: "personal",
    name: DEFAULT_COLLECTION_NAME,
    kind: "personal",
    isDefault: true,
    writable: true
  }
];

interface JmapAddressBookItem {
  id: string;
  name?: string;
  isDefault?: boolean;
  isSubscribed?: boolean;
  shareWith?: Record<string, unknown> | null;
  myRights?: {
    mayWrite?: boolean;
    mayRead?: boolean;
  };
}

interface JsContactCardItem {
  id: string;
  addressBookIds?: Record<string, boolean>;
  kind?: "individual" | "org" | "group";
  name?: {
    full?: string;
    components?: Array<{ kind?: string; value?: string }>;
  };
  organizations?: Record<string, { name?: string }>;
  emails?: Record<
    string,
    { address?: string; contexts?: Record<string, boolean>; pref?: number }
  >;
  phones?: Record<
    string,
    { number?: string; contexts?: Record<string, boolean>; pref?: number }
  >;
  notes?: Record<string, { note?: string }>;
  members?: Record<string, boolean>;
}

interface JmapSetPayload {
  created?: Record<string, { id: string }>;
  updated?: Record<string, unknown>;
  destroyed?: string[];
  notCreated?: Record<string, { type?: string; description?: string }>;
  notUpdated?: Record<string, { type?: string; description?: string }>;
  notDestroyed?: Record<string, { type?: string; description?: string }>;
}

export function hasJmapContactsCapability(
  session: JmapSession | undefined,
  accountId: string
): boolean {
  if (!session) return false;
  const accountCaps = session.accounts?.[accountId]?.accountCapabilities ?? {};
  return Boolean(
    session.capabilities?.[JMAP_CONTACTS_CAPABILITY] ||
      accountCaps[JMAP_CONTACTS_CAPABILITY]
  );
}

function readLocalCache(accountId: string): ContactsStoreState | null {
  try {
    const raw = localStorage.getItem(`${LOCAL_STORAGE_PREFIX}${accountId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ContactsStoreState>;
    if (!parsed || !Array.isArray(parsed.books) || !Array.isArray(parsed.contacts)) {
      return null;
    }
    return {
      books: parsed.books.length > 0 ? parsed.books : DEFAULT_ADDRESS_BOOKS,
      contacts: parsed.contacts
    };
  } catch {
    return null;
  }
}

function writeLocalCache(accountId: string, state: ContactsStoreState): void {
  try {
    localStorage.setItem(
      `${LOCAL_STORAGE_PREFIX}${accountId}`,
      JSON.stringify(state)
    );
  } catch {
    // ignore storage quota errors
  }
}

function mapAddressBook(item: JmapAddressBookItem): AddressBookSidebarItem {
  const kind = item.isSubscribed
    ? "subscription"
    : item.shareWith && Object.keys(item.shareWith).length > 0
      ? "shared"
      : "personal";
  return {
    id: item.id,
    name: item.name?.trim() || "Address book",
    kind,
    isDefault: Boolean(item.isDefault),
    writable: item.myRights ? item.myRights.mayWrite !== false : kind !== "subscription"
  };
}

function contextLabel(contexts?: Record<string, boolean>): string | undefined {
  if (!contexts) return undefined;
  const active = Object.entries(contexts).find(([, v]) => Boolean(v));
  if (!active) return undefined;
  const raw = active[0];
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

function mapJsContactCard(
  card: JsContactCardItem,
  fallbackBookId: string
): ContactRef {
  const bookId =
    Object.entries(card.addressBookIds ?? {}).find(([, v]) => Boolean(v))?.[0] ??
    fallbackBookId;

  const emails: ContactValue[] = Object.values(card.emails ?? {})
    .filter((entry) => Boolean(entry.address?.trim()))
    .map((entry) => ({
      value: entry.address!.trim(),
      type: contextLabel(entry.contexts),
      preferred: entry.pref === 1
    }));

  const phones: ContactValue[] = Object.values(card.phones ?? {})
    .filter((entry) => Boolean(entry.number?.trim()))
    .map((entry) => ({
      value: entry.number!.trim(),
      type: contextLabel(entry.contexts),
      preferred: entry.pref === 1
    }));

  const orgName = Object.values(card.organizations ?? {})
    .map((o) => o.name?.trim())
    .find(Boolean);

  const fullFromComponents = (card.name?.components ?? [])
    .map((c) => c.value?.trim())
    .filter(Boolean)
    .join(" ");
  const displayName =
    card.name?.full?.trim() ||
    fullFromComponents ||
    orgName ||
    emails[0]?.value ||
    "Unnamed contact";

  const notesText = Object.values(card.notes ?? {})
    .map((n) => n.note?.trim())
    .filter(Boolean)
    .join("\n");

  const memberCount = card.members ? Object.keys(card.members).length : undefined;

  return {
    id: card.id,
    bookId,
    kind: card.kind ?? "individual",
    displayName,
    organization: orgName || undefined,
    emails: emails.length > 0 ? emails : undefined,
    phones: phones.length > 0 ? phones : undefined,
    notes: notesText || undefined,
    memberCount
  };
}

function toJsContactPayload(
  bookId: string,
  value: ContactFormValue
): Record<string, unknown> {
  const emails: Record<string, Record<string, unknown>> = {};
  value.emails
    .map((e, i) => ({ ...e, idx: i }))
    .filter((e) => e.value.trim() !== "")
    .forEach((e, idx) => {
      const ctxKey = (e.type || "work").toLowerCase();
      emails[`e${idx}`] = {
        "@type": "EmailAddress",
        address: e.value.trim(),
        contexts: { [ctxKey]: true },
        ...(idx === 0 || e.preferred ? { pref: 1 } : {})
      };
    });

  const phones: Record<string, Record<string, unknown>> = {};
  value.phones
    .map((p, i) => ({ ...p, idx: i }))
    .filter((p) => p.value.trim() !== "")
    .forEach((p, idx) => {
      const ctxKey = (p.type || "mobile").toLowerCase();
      phones[`p${idx}`] = {
        "@type": "Phone",
        number: p.value.trim(),
        contexts: { [ctxKey]: true },
        ...(idx === 0 || p.preferred ? { pref: 1 } : {})
      };
    });

  const displayName =
    value.displayName.trim() ||
    value.emails.find((e) => e.value.trim())?.value.trim() ||
    "Unnamed contact";

  const payload: Record<string, unknown> = {
    addressBookIds: { [bookId]: true },
    kind: "individual",
    name: { full: displayName },
    emails,
    phones
  };

  if (value.organization.trim()) {
    payload.organizations = {
      org1: { "@type": "Organization", name: value.organization.trim() }
    };
  } else {
    payload.organizations = null;
  }

  if (value.notes.trim()) {
    payload.notes = {
      n1: { "@type": "Note", note: value.notes.trim() }
    };
  } else {
    payload.notes = null;
  }

  return payload;
}

function toContactRef(
  id: string,
  bookId: string,
  value: ContactFormValue
): ContactRef {
  const cleanEmails = value.emails
    .filter((e) => e.value.trim() !== "")
    .map((e, idx) => ({
      value: e.value.trim(),
      type: e.type || "Work",
      preferred: Boolean(e.preferred ?? idx === 0)
    }));
  const cleanPhones = value.phones
    .filter((p) => p.value.trim() !== "")
    .map((p, idx) => ({
      value: p.value.trim(),
      type: p.type || "Mobile",
      preferred: Boolean(p.preferred ?? idx === 0)
    }));

  const displayName =
    value.displayName.trim() || cleanEmails[0]?.value || "Unnamed contact";

  return {
    id,
    bookId,
    kind: "individual",
    displayName,
    organization: value.organization.trim() || undefined,
    emails: cleanEmails.length > 0 ? cleanEmails : undefined,
    phones: cleanPhones.length > 0 ? cleanPhones : undefined,
    notes: value.notes.trim() || undefined
  };
}

function assertSetSucceeded(
  methodResponses: Awaited<ReturnType<typeof jmapRequest>>["methodResponses"],
  callId: string,
  label: string
): JmapSetPayload {
  const errResp = methodResponses.find((r) => isErrorResponse(r));
  if (errResp) {
    const desc = String(
      (errResp[1] as { description?: string; type?: string } | undefined)
        ?.description ??
        (errResp[1] as { type?: string } | undefined)?.type ??
        "JMAP error"
    );
    throw new Error(`${label} failed: ${desc}`);
  }
  const payload = findResponse<JmapSetPayload>(methodResponses, callId) ?? {};
  const firstRejection =
    Object.values(payload.notCreated ?? {})[0] ??
    Object.values(payload.notUpdated ?? {})[0] ??
    Object.values(payload.notDestroyed ?? {})[0];
  if (firstRejection) {
    throw new Error(
      `${label} rejected: ${firstRejection.description || firstRejection.type || "server error"}`
    );
  }
  return payload;
}

async function withDefaultAddressBookName(
  auth: AuthState,
  booksRaw: JmapAddressBookItem[]
): Promise<AddressBookSidebarItem[]> {
  const books = booksRaw.map(mapAddressBook);
  const renameId = defaultCollectionRenameId(
    books.map((book, index) => ({
      id: book.id,
      name: book.name,
      kind: book.kind,
      writable: book.writable,
      isDefault: booksRaw[index]?.isDefault
    })),
    auth.session.accounts?.[auth.accountId]?.name ?? ""
  );
  if (!renameId) return books;

  const callId = generateCallId("bookRename");
  const res = await jmapRequest(
    auth.session.apiUrl,
    auth.authHeader,
    [JMAP_CORE_CAPABILITY, JMAP_CONTACTS_CAPABILITY],
    [
      [
        "AddressBook/set",
        {
          accountId: auth.accountId,
          update: { [renameId]: { name: DEFAULT_COLLECTION_NAME } }
        },
        callId
      ]
    ]
  );
  try {
    assertSetSucceeded(res.methodResponses, callId, "Rename address book");
  } catch {
    return books;
  }
  return books.map((book) =>
    book.id === renameId ? { ...book, name: DEFAULT_COLLECTION_NAME } : book
  );
}

export async function loadContactsData(
  auth: AuthState | null
): Promise<ContactsStoreState> {
  const fallback: ContactsStoreState = {
    books: DEFAULT_ADDRESS_BOOKS,
    contacts: []
  };
  if (!auth) return fallback;
  const cached = readLocalCache(auth.accountId);

  if (!hasJmapContactsCapability(auth.session, auth.accountId)) {
    return cached ?? fallback;
  }

  try {
    const bookCallId = generateCallId("addrBooks");
    const cardCallId = generateCallId("cards");
    const res = await jmapRequest(
      auth.session.apiUrl,
      auth.authHeader,
      [JMAP_CORE_CAPABILITY, JMAP_CONTACTS_CAPABILITY],
      [
        ["AddressBook/get", { accountId: auth.accountId }, bookCallId],
        ["ContactCard/get", { accountId: auth.accountId }, cardCallId]
      ]
    );
    const errResp = res.methodResponses.find((r) => isErrorResponse(r));
    if (errResp) {
      throw new Error(
        String(
          (errResp[1] as { description?: string; type?: string } | undefined)
            ?.description ??
            (errResp[1] as { type?: string } | undefined)?.type ??
            "JMAP error"
        )
      );
    }
    const booksRaw =
      findResponse<{ list?: JmapAddressBookItem[] }>(
        res.methodResponses,
        bookCallId
      )?.list ?? [];
    const cardsRaw =
      findResponse<{ list?: JsContactCardItem[] }>(
        res.methodResponses,
        cardCallId
      )?.list ?? [];

    let books = booksRaw.map(mapAddressBook);
    try {
      books = await withDefaultAddressBookName(auth, booksRaw);
    } catch (renameErr) {
      console.warn("[loadContactsData] Rename failed, using data without rename:", renameErr);
    }
    
    const defaultBookId =
      books.find((b) => b.isDefault)?.id ?? books[0]?.id ?? "";
    const contacts = cardsRaw.map((c) => mapJsContactCard(c, defaultBookId));

    const nextState = { books, contacts };
    writeLocalCache(auth.accountId, nextState);
    return nextState;
  } catch {
    return cached ?? fallback;
  }
}

export async function createContactCard(
  auth: AuthState | null,
  bookId: string,
  value: ContactFormValue
): Promise<ContactRef> {
  const localId = `contact-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  let contact = toContactRef(localId, bookId, value);

  if (!auth) return contact;

  if (hasJmapContactsCapability(auth.session, auth.accountId)) {
    const callId = generateCallId("cardCreate");
    const res = await jmapRequest(
      auth.session.apiUrl,
      auth.authHeader,
      [JMAP_CORE_CAPABILITY, JMAP_CONTACTS_CAPABILITY],
      [
        [
          "ContactCard/set",
          {
            accountId: auth.accountId,
            create: { c1: toJsContactPayload(bookId, value) }
          },
          callId
        ]
      ]
    );
    const payload = assertSetSucceeded(
      res.methodResponses,
      callId,
      "Create contact"
    );
    const serverId = payload.created?.c1?.id;
    if (serverId) {
      contact = { ...contact, id: serverId };
    }
  }

  const cached = readLocalCache(auth.accountId) ?? {
    books: DEFAULT_ADDRESS_BOOKS,
    contacts: []
  };
  writeLocalCache(auth.accountId, {
    ...cached,
    contacts: [...cached.contacts, contact]
  });
  return contact;
}

export async function updateContactCard(
  auth: AuthState | null,
  existing: ContactRef,
  value: ContactFormValue
): Promise<ContactRef> {
  const updated = toContactRef(existing.id, existing.bookId, value);
  if (!auth) return updated;

  if (hasJmapContactsCapability(auth.session, auth.accountId)) {
    const callId = generateCallId("cardUpdate");
    const res = await jmapRequest(
      auth.session.apiUrl,
      auth.authHeader,
      [JMAP_CORE_CAPABILITY, JMAP_CONTACTS_CAPABILITY],
      [
        [
          "ContactCard/set",
          {
            accountId: auth.accountId,
            update: {
              [existing.id]: toJsContactPayload(existing.bookId, value)
            }
          },
          callId
        ]
      ]
    );
    assertSetSucceeded(res.methodResponses, callId, "Update contact");
  }

  const cached = readLocalCache(auth.accountId) ?? {
    books: DEFAULT_ADDRESS_BOOKS,
    contacts: []
  };
  writeLocalCache(auth.accountId, {
    ...cached,
    contacts: cached.contacts.map((c) => (c.id === existing.id ? updated : c))
  });
  return updated;
}

export async function deleteContactCard(
  auth: AuthState | null,
  contactId: string
): Promise<void> {
  if (!auth) return;

  if (hasJmapContactsCapability(auth.session, auth.accountId)) {
    const callId = generateCallId("cardDestroy");
    const res = await jmapRequest(
      auth.session.apiUrl,
      auth.authHeader,
      [JMAP_CORE_CAPABILITY, JMAP_CONTACTS_CAPABILITY],
      [
        [
          "ContactCard/set",
          {
            accountId: auth.accountId,
            destroy: [contactId]
          },
          callId
        ]
      ]
    );
    assertSetSucceeded(res.methodResponses, callId, "Delete contact");
  }

  const cached = readLocalCache(auth.accountId) ?? {
    books: DEFAULT_ADDRESS_BOOKS,
    contacts: []
  };
  writeLocalCache(auth.accountId, {
    ...cached,
    contacts: cached.contacts.filter((c) => c.id !== contactId)
  });
}

export async function createAddressBook(
  auth: AuthState | null,
  name: string
): Promise<AddressBookSidebarItem> {
  const trimmed = name.trim();
  const localId = `book-${Date.now()}`;
  let book: AddressBookSidebarItem = {
    id: localId,
    name: trimmed,
    kind: "personal",
    writable: true
  };

  if (!auth) return book;

  if (hasJmapContactsCapability(auth.session, auth.accountId)) {
    const callId = generateCallId("bookCreate");
    const res = await jmapRequest(
      auth.session.apiUrl,
      auth.authHeader,
      [JMAP_CORE_CAPABILITY, JMAP_CONTACTS_CAPABILITY],
      [
        [
          "AddressBook/set",
          {
            accountId: auth.accountId,
            create: { b1: { name: trimmed } }
          },
          callId
        ]
      ]
    );
    const payload = assertSetSucceeded(
      res.methodResponses,
      callId,
      "Create address book"
    );
    const serverId = payload.created?.b1?.id;
    if (serverId) {
      book = { ...book, id: serverId };
    }
  }

  const cached = readLocalCache(auth.accountId) ?? {
    books: DEFAULT_ADDRESS_BOOKS,
    contacts: []
  };
  writeLocalCache(auth.accountId, {
    ...cached,
    books: [...cached.books, book]
  });
  return book;
}
