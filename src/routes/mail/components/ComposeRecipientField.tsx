import { useId, useMemo, useState, type KeyboardEvent, type ReactNode } from "react";
import type { ContactRef } from "@pretorianx/mailduck-design-system";
import { BookUser } from "lucide-react";
import { useTranslation } from "react-i18next";

import {
  activeRecipientQuery,
  addressBookChoices,
  appendRecipient,
  replaceActiveRecipient,
  suggestRecipients
} from "../recipientSuggest";
import mailStyles from "../../mail.module.css";
import styles from "./composeRecipientField.module.css";

type ComposeRecipientFieldProps = {
  label: string;
  placeholder: string;
  value: string;
  disabled: boolean;
  contacts: ContactRef[];
  onChange: (value: string) => void;
  headerExtra?: ReactNode;
};

export function ComposeRecipientField({
  label,
  placeholder,
  value,
  disabled,
  contacts,
  onChange,
  headerExtra
}: ComposeRecipientFieldProps) {
  const { t } = useTranslation();
  const inputId = useId();
  const listId = useId();
  const [activeIndex, setActiveIndex] = useState(0);
  const [closedQuery, setClosedQuery] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);

  const query = activeRecipientQuery(value);
  const matches = useMemo(() => suggestRecipients(contacts, value), [contacts, value]);
  const choices = useMemo(() => addressBookChoices(contacts, value), [contacts, value]);
  const listOpen = !disabled && matches.length > 0 && closedQuery !== query;
  const selectedIndex = matches.length === 0 ? 0 : Math.min(activeIndex, matches.length - 1);

  function choose(email: string) {
    const next = replaceActiveRecipient(value, email);
    setClosedQuery(activeRecipientQuery(next));
    setActiveIndex(0);
    onChange(next);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      if (!listOpen) return;
      event.preventDefault();
      setClosedQuery(query);
      return;
    }
    if (!listOpen) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex(Math.min(selectedIndex + 1, matches.length - 1));
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex(Math.max(selectedIndex - 1, 0));
      return;
    }
    if (event.key === "Enter") {
      const match = matches[selectedIndex];
      if (!match) return;
      event.preventDefault();
      choose(match.email);
    }
  }

  return (
    <div className={mailStyles.field}>
      <div className={mailStyles.fieldHeaderRow}>
        <label htmlFor={inputId} className={mailStyles.fieldLabel}>
          {label}
        </label>
        <div className={mailStyles.fieldActions}>
          {headerExtra}
          <button
            type="button"
            className={mailStyles.miniToggle}
            aria-label={t("mail.openAddressBook")}
            title={t("mail.openAddressBook")}
            disabled={disabled}
            onClick={() => setPickerOpen(true)}
          >
            <BookUser className={mailStyles.icon} aria-hidden="true" />
          </button>
        </div>
      </div>
      <div className={styles.inputWrap}>
        <input
          id={inputId}
          className={mailStyles.input}
          type="email"
          placeholder={placeholder}
          value={value}
          disabled={disabled}
          autoComplete="off"
          aria-autocomplete="list"
          aria-expanded={listOpen}
          aria-controls={listOpen ? listId : undefined}
          onChange={(event) => {
            setClosedQuery(null);
            setActiveIndex(0);
            onChange(event.target.value);
          }}
          onKeyDown={onKeyDown}
        />
        {listOpen && (
          <ul id={listId} className={styles.list} role="listbox" aria-label={t("mail.contactSuggestions", { field: label })}>
            {matches.map((match, index) => (
              <li key={`${match.contactId}:${match.email}`}>
                <button
                  type="button"
                  role="option"
                  className={styles.option}
                  aria-selected={index === selectedIndex}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => choose(match.email)}
                >
                  <span className={styles.name}>{match.displayName}</span>{" "}
                  <span className={styles.email}>{match.email}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {pickerOpen && (
        <div
          className={mailStyles.confirmOverlay}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setPickerOpen(false);
          }}
        >
          <div
            className={mailStyles.confirmModal}
            role="dialog"
            aria-modal="true"
            aria-label={t("mail.addressBook")}
            tabIndex={-1}
            onKeyDown={(event) => {
              if (event.key !== "Escape") return;
              event.preventDefault();
              setPickerOpen(false);
            }}
          >
            <div className={mailStyles.confirmTitle}>{t("mail.addressBook")}</div>
            {choices.length === 0 ? (
              <div className={mailStyles.confirmBody}>{t("mail.addressBookEmpty")}</div>
            ) : (
              <ul className={styles.choiceList}>
                {choices.map((choice) => (
                  <li key={`${choice.contactId}:${choice.email}`}>
                    <button
                      type="button"
                      className={styles.choice}
                      onClick={() => {
                        onChange(appendRecipient(value, choice.email));
                        setPickerOpen(false);
                      }}
                    >
                      <span className={styles.name}>{choice.displayName}</span>{" "}
                      <span className={styles.email}>{choice.email}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className={mailStyles.confirmActions}>
              <button type="button" className={mailStyles.secondaryButton} onClick={() => setPickerOpen(false)}>
                {t("common.close")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
