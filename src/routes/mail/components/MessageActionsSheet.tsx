import { useTranslation } from "react-i18next";
import { FileDown, Filter, Forward, Mail, MailOpen, Reply, Star, Trash2 } from "lucide-react";
import { AnchoredActionMenu } from "./AnchoredActionMenu";
import type { Message } from "../types";
import styles from "../../mail.module.css";

type MessageActionsSheetProps = {
  message: Message;
  auth: { session: { downloadUrl: string }; authHeader: string; accountId: string } | null;
  onClose: () => void;
  anchor: HTMLButtonElement | null;
  onCompose: (message: Message, kind: "reply" | "forward") => void;
  onToggleStar: (id: string) => void;
  onToggleUnread: (id: string) => void;
  onDelete: (id: string) => void;
  onDownloadEml: (message: Message) => void;
  onCreateFilter?: (message: Message) => void;
};

export function MessageActionsSheet({
  message,
  auth,
  onClose,
  anchor,
  onCompose,
  onToggleStar,
  onToggleUnread,
  onDelete,
  onDownloadEml,
  onCreateFilter
}: MessageActionsSheetProps) {
  const { t } = useTranslation();

  const items = (
    <>
      <button
        role={anchor ? "menuitem" : undefined}
        className={styles.sendMenuItem}
        type="button"
        onClick={() => {
          onClose();
          onCompose(message, "reply");
        }}
      >
        <span className={styles.sendMenuItemRow}>
          <Reply className={styles.icon} aria-hidden="true" />
          {t("mail.reply")}
        </span>
      </button>

      <button
        role={anchor ? "menuitem" : undefined}
        className={styles.sendMenuItem}
        type="button"
        onClick={() => {
          onClose();
          onCompose(message, "forward");
        }}
      >
        <span className={styles.sendMenuItemRow}>
          <Forward className={styles.icon} aria-hidden="true" />
          {t("mail.forward")}
        </span>
      </button>

      <button
        role={anchor ? "menuitem" : undefined}
        className={styles.sendMenuItem}
        type="button"
        onClick={() => {
          onToggleStar(message.id);
          onClose();
        }}
      >
        <span className={styles.sendMenuItemRow}>
          <Star className={styles.icon} aria-hidden="true" />
          {message.starred ? t("mail.unstar") : t("mail.star")}
        </span>
      </button>

      <button
        role={anchor ? "menuitem" : undefined}
        className={styles.sendMenuItem}
        type="button"
        onClick={() => {
          onToggleUnread(message.id);
          onClose();
        }}
      >
        <span className={styles.sendMenuItemRow}>
          {message.unread ? (
            <MailOpen className={styles.icon} aria-hidden="true" />
          ) : (
            <Mail className={styles.icon} aria-hidden="true" />
          )}
          {message.unread ? t("mail.markRead") : t("mail.markUnread")}
        </span>
      </button>

      <button
        role={anchor ? "menuitem" : undefined}
        className={styles.sendMenuItem}
        type="button"
        disabled={!auth || !message.blobId}
        onClick={() => {
          onDownloadEml(message);
          onClose();
        }}
      >
        <span className={styles.sendMenuItemRow}>
          <FileDown className={styles.icon} aria-hidden="true" />
          {t("mail.downloadSourceEml")}
        </span>
      </button>

      {onCreateFilter ? (
        <button
          role={anchor ? "menuitem" : undefined}
          className={styles.sendMenuItem}
          type="button"
          onClick={() => {
            onCreateFilter(message);
            onClose();
          }}
        >
          <span className={styles.sendMenuItemRow}>
            <Filter className={styles.icon} aria-hidden="true" />
            {t("mail.createFilterFromMessage")}
          </span>
        </button>
      ) : null}

      <button
        role={anchor ? "menuitem" : undefined}
        className={styles.sendMenuItem}
        type="button"
        onClick={() => {
          onDelete(message.id);
          onClose();
        }}
      >
        <span className={styles.sendMenuItemRow}>
          <Trash2 className={styles.icon} aria-hidden="true" />
          {t("common.delete")}
        </span>
      </button>
    </>
  );
  if (anchor)
    return (
      <AnchoredActionMenu label={t("mail.messageActions")} anchor={anchor} onClose={onClose}>
        {items}
      </AnchoredActionMenu>
    );

  return (
    <div
      className={styles.sheetOverlay}
      role="dialog"
      aria-modal="true"
      aria-label={t("mail.messageActions")}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={styles.sheet} role="document">
        <div className={styles.sheetHeader}>
          <div className={styles.sheetTitle}>{t("mail.actions")}</div>
        </div>
        <div className={styles.sheetBody}>{items}</div>
      </div>
    </div>
  );
}
