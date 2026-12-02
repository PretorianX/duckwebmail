import { useTranslation } from "react-i18next";
import {
  FileDown,
  Filter,
  Forward,
  Mail,
  MailOpen,
  Reply,
  Star,
  Trash2
} from "lucide-react";
import { buildForwardDraft, buildReplyDraft } from "../../../jmap/replyForward";
import type { Message, ComposeDraft } from "../types";
import styles from "../../mail.module.css";

type MessageActionsSheetProps = {
  message: Message;
  auth: { session: { downloadUrl: string }; authHeader: string; accountId: string } | null;
  onClose: () => void;
  onReply: (draft: Partial<ComposeDraft>) => void;
  onForward: (draft: Partial<ComposeDraft>) => void;
  onToggleStar: (id: string) => void;
  onToggleUnread: (id: string) => void;
  onDelete: (id: string) => void;
  onDownloadEml: (message: Message) => void;
  onCreateFilter?: (message: Message) => void;
  ensureBodyLoaded: (
    messageId: string
  ) => Promise<{ html?: string; text?: string; originalHtml?: string } | undefined>;
};

export function MessageActionsSheet({
  message,
  auth,
  onClose,
  onReply,
  onForward,
  onToggleStar,
  onToggleUnread,
  onDelete,
  onDownloadEml,
  onCreateFilter,
  ensureBodyLoaded
}: MessageActionsSheetProps) {
  const { t } = useTranslation();

  const handleReplyClick = async () => {
    const body = await ensureBodyLoaded(message.id);
    const source = {
      from: message.from,
      to: message.to,
      subject: message.subject,
      text: body?.text ?? message.text,
      html: body?.originalHtml || body?.html || message.originalHtml || message.html,
      messageId: message.messageId,
      references: message.references,
      receivedAt: message.receivedAt
    };
    const draft = buildReplyDraft(source);
    onReply({
      to: draft.to,
      subject: draft.subject,
      body: draft.body,
      inReplyTo: draft.inReplyTo,
      references: draft.references
    });
    onClose();
  };

  const handleForwardClick = async () => {
    const body = await ensureBodyLoaded(message.id);
    const source = {
      from: message.from,
      to: message.to,
      subject: message.subject,
      text: body?.text ?? message.text,
      html: body?.originalHtml || body?.html || message.originalHtml || message.html,
      messageId: message.messageId,
      references: message.references,
      receivedAt: message.receivedAt
    };
    const draft = buildForwardDraft(source);
    onForward({
      to: draft.to,
      subject: draft.subject,
      body: draft.body,
      inReplyTo: draft.inReplyTo,
      references: draft.references
    });
    onClose();
  };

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
        <div className={styles.sheetBody}>
          <button
            className={styles.sendMenuItem}
            type="button"
            onClick={() => void handleReplyClick()}
          >
            <span className={styles.sendMenuItemRow}>
              <Reply className={styles.icon} aria-hidden="true" />
              {t("mail.reply")}
            </span>
          </button>

          <button
            className={styles.sendMenuItem}
            type="button"
            onClick={() => void handleForwardClick()}
          >
            <span className={styles.sendMenuItemRow}>
              <Forward className={styles.icon} aria-hidden="true" />
              {t("mail.forward")}
            </span>
          </button>

          <button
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
        </div>
      </div>
    </div>
  );
}
