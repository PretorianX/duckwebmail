import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  ALL_CONTACTS_ID,
  Alert,
  Button,
  ConfirmDialog,
  ContactFormModal,
  Input,
  Modal,
  WebmailAddressBook,
  type AddressBookSidebarItem,
  type ContactFormValue,
  type ContactRef
} from "@pretorianx/mailduck-design-system";

import { AdSlot } from "../ads/AdSlot";
import { ModuleAdColumn } from "../ads/ModuleAdColumn";
import { useAuth } from "../auth/AuthContext";
import { getDeployEnv } from "../config/deployEnv";
import {
  createAddressBook,
  createContactCard,
  DEFAULT_ADDRESS_BOOKS,
  deleteContactCard,
  loadContactsData,
  updateContactCard
} from "../jmap/contacts";
import { useRealtimeSubscription } from "../realtime/RealtimeContext";
import ModuleShell from "../shared/ModuleShell";
import { useSignedInEmail } from "../shared/useSignedInEmail";
import ProfileMenu from "../shared/ProfileMenu";

const branding = getDeployEnv("VITE_LOGIN_BRANDING")?.trim() || "DuckWebmail";

const EMPTY_CONTACT_FORM: ContactFormValue = {
  displayName: "",
  organization: "",
  emails: [{ value: "", type: "work", preferred: true }],
  phones: [{ value: "", type: "mobile", preferred: true }],
  notes: ""
};

function toContactFormValue(contact: ContactRef): ContactFormValue {
  return {
    displayName: contact.displayName,
    organization: contact.organization ?? "",
    emails:
      contact.emails && contact.emails.length > 0
        ? contact.emails.map((e) => ({
            value: e.value,
            type: (e.type || "work").toLowerCase(),
            preferred: e.preferred
          }))
        : [{ value: "", type: "work", preferred: true }],
    phones:
      contact.phones && contact.phones.length > 0
        ? contact.phones.map((p) => ({
            value: p.value,
            type: (p.type || "mobile").toLowerCase(),
            preferred: p.preferred
          }))
        : [{ value: "", type: "mobile", preferred: true }],
    notes: contact.notes ?? ""
  };
}

export default function ContactsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const authCtx = useAuth();
  const auth = authCtx.activeAuth;
  const hasFullAuthProfile = Boolean(
    (authCtx as { activeProfile?: unknown }).activeProfile
  );
  const { email, copyEmail } = useSignedInEmail();

  const [books, setBooks] = useState<AddressBookSidebarItem[]>(DEFAULT_ADDRESS_BOOKS);
  const [contacts, setContacts] = useState<ContactRef[]>([]);
  const [activeBookId, setActiveBookId] = useState<string>(DEFAULT_ADDRESS_BOOKS[0].id);
  const [selectedContactId, setSelectedContactId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editingContact, setEditingContact] = useState<ContactRef | null>(null);
  const [formValue, setFormValue] = useState<ContactFormValue>(EMPTY_CONTACT_FORM);

  const [deleteTarget, setDeleteTarget] = useState<ContactRef | null>(null);
  const [bookModalOpen, setBookModalOpen] = useState(false);
  const [newBookName, setNewBookName] = useState("");

  const editorOpenRef = useRef(false);
  editorOpenRef.current = formOpen || bookModalOpen || deleteTarget !== null;

  const reloadContacts = useCallback(async () => {
    if (editorOpenRef.current) return;
    const data = await loadContactsData(auth);
    if (editorOpenRef.current) return;
    setBooks(data.books);
    setContacts(data.contacts);
    const preferredBook =
      data.books.find((book) => book.isDefault)?.id ?? data.books[0]?.id ?? DEFAULT_ADDRESS_BOOKS[0].id;
    setActiveBookId((prev) =>
      prev === ALL_CONTACTS_ID || data.books.some((book) => book.id === prev) ? prev : preferredBook
    );
  }, [auth]);

  useEffect(() => {
    void reloadContacts();
  }, [reloadContacts]);

  useRealtimeSubscription(["ContactCard"], () => {
    if (editorOpenRef.current) return;
    void reloadContacts();
  });

  const targetCreateBookId = useMemo(() => {
    const activeBook = books.find((b) => b.id === activeBookId);
    if (activeBook && activeBook.writable !== false) return activeBook.id;
    return (
      books.find((b) => b.writable !== false && b.isDefault)?.id ??
      books.find((b) => b.writable !== false)?.id ??
      books[0]?.id ??
      "personal"
    );
  }, [activeBookId, books]);

  const openCreateModal = () => {
    setErrorMessage(null);
    setEditingContact(null);
    setFormValue(EMPTY_CONTACT_FORM);
    setFormOpen(true);
  };

  const openEditModal = (contact: ContactRef) => {
    setErrorMessage(null);
    setEditingContact(contact);
    setFormValue(toContactFormValue(contact));
    setFormOpen(true);
  };

  const handleSubmitContact = async () => {
    const hasIdentity =
      formValue.displayName.trim() !== "" ||
      formValue.emails.some((e) => e.value.trim() !== "");
    if (!hasIdentity) {
      window.alert(t("contacts.nameOrEmailRequired"));
      return;
    }

    try {
      setErrorMessage(null);
      if (editingContact) {
        const updated = await updateContactCard(auth, editingContact, formValue);
        setContacts((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
        setSelectedContactId(updated.id);
      } else {
        const created = await createContactCard(auth, targetCreateBookId, formValue);
        setContacts((prev) => [...prev, created]);
        setSelectedContactId(created.id);
      }
      setFormOpen(false);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : t("contacts.saveFailed")
      );
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      setErrorMessage(null);
      await deleteContactCard(auth, deleteTarget.id);
      setContacts((prev) => prev.filter((c) => c.id !== deleteTarget.id));
      if (selectedContactId === deleteTarget.id) {
        setSelectedContactId(null);
      }
      setDeleteTarget(null);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : t("contacts.deleteFailed")
      );
      setDeleteTarget(null);
    }
  };

  const handleCreateBook = async () => {
    const trimmed = newBookName.trim();
    if (!trimmed) return;
    try {
      setErrorMessage(null);
      const book = await createAddressBook(auth, trimmed);
      setBooks((prev) => [...prev, book]);
      setActiveBookId(book.id);
      setSelectedContactId(null);
      setNewBookName("");
      setBookModalOpen(false);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : t("contacts.createBookFailed")
      );
    }
  };

  return (
    <ModuleShell active="contacts">
      {errorMessage ? (
        <div style={{ padding: "8px 16px 0" }}>
          <Alert variant="error">{errorMessage}</Alert>
        </div>
      ) : null}
      <ModuleAdColumn>
        <WebmailAddressBook
          sidebarExtra={<AdSlot placement="sidebar" />}
          showNavRail={false}
          brandTitle={branding}
          accountEmail={email ?? undefined}
          onAccountEmail={email ? copyEmail : undefined}
          headerTrailing={hasFullAuthProfile ? <ProfileMenu /> : undefined}
          books={books}
          contacts={contacts}
          activeBookId={activeBookId}
          onSelectBook={setActiveBookId}
          selectedContactId={selectedContactId}
          onSelectContact={setSelectedContactId}
          onCreateContact={openCreateModal}
          onCreateBook={() => {
            setNewBookName("");
            setBookModalOpen(true);
          }}
          onEditContact={openEditModal}
          onDeleteContact={(contact) => setDeleteTarget(contact)}
          onComposeToContact={(emails) => {
            navigate("/mail", {
              state: { composeDraft: { to: emails.join(", ") } }
            });
          }}
        />
      </ModuleAdColumn>

      <ContactFormModal
        open={formOpen}
        title={
          editingContact
            ? t("contacts.editContact")
            : t("contacts.createContact")
        }
        value={formValue}
        onChange={setFormValue}
        onSubmit={() => void handleSubmitContact()}
        onCancel={() => setFormOpen(false)}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        variant="danger"
        title={t("contacts.deleteContactTitle")}
        message={t("contacts.deleteContactConfirm", {
          name: deleteTarget?.displayName ?? ""
        })}
        confirmLabel={t("common.delete")}
        cancelLabel={t("common.cancel")}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />

      <Modal
        open={bookModalOpen}
        onClose={() => setBookModalOpen(false)}
        title={t("contacts.createBookTitle")}
        maxWidth="420px"
        footer={
          <>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setBookModalOpen(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              variant="primary"
              onClick={() => void handleCreateBook()}
            >
              {t("common.save")}
            </Button>
          </>
        }
      >
        <Input
          label={t("contacts.bookNameLabel")}
          aria-label={t("contacts.bookNameLabel")}
          value={newBookName}
          placeholder={t("contacts.bookNamePlaceholder")}
          onChange={(e) => setNewBookName(e.target.value)}
        />
      </Modal>
    </ModuleShell>
  );
}
