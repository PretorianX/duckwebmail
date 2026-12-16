import { createPortal } from "react-dom";
import { useReaderScroll } from "../hooks/useReaderScroll";
import {
  memo,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
  type HTMLAttributes,
  type MutableRefObject
} from "react";
import { useTranslation } from "react-i18next";
import {
  ChevronDown,
  ChevronRight,
  LoaderCircle,
  Maximize2,
  Minimize2,
  Reply,
  Forward,
  MoreHorizontal,
  Paperclip
} from "lucide-react";
import { formatSenderForList } from "../../../jmap/email";
import { normalizeBimiDomainKey } from "../../../jmap/bimi";
import SafeEmailViewer from "../../../shared/SafeEmailViewer";
import type { Attachment, Message } from "../types";
import { formatListArrivalTime, getBimiInitial, formatBytes } from "../utils";
import styles from "../../mail.module.css";

type MessageRowProps = {
  msg: Message;
  isOpen: boolean;
  canDragEmails: boolean;
  bimiLogos: Map<string, string | null>;
  bodyLoading: boolean;
  bodyError: string | undefined;
  expandedAttachmentIds: Set<string>;
  expandedToIds: Set<string>;
  folderIdRef: MutableRefObject<string>;
  onToggleExpanded: (id: string) => void;
  onToggleAttachments: (id: string) => void;
  onToggleToIds: (id: string) => void;
  adaptive: boolean;
  desktopMenu: boolean;
  actionsOpen: boolean;
  onRowActionsClick: (id: string, button: HTMLButtonElement) => void;
  onCompose: (message: Message, kind: "reply" | "forward") => void;
  focused: boolean;
  focusHost: RefObject<HTMLDivElement>;
  setFocusedId: (id: string | null) => void;
  readerOffsets: Map<string, number>;
  onAttachmentAction: (attachment: Attachment) => void;
  onDragStart: (emailId: string, fromFolderId: string) => void;
  onDragEnd: () => void;
};

export const MessageRow = memo(function MessageRow({
  msg,
  isOpen,
  canDragEmails,
  bimiLogos,
  bodyLoading,
  bodyError,
  expandedAttachmentIds,
  expandedToIds,
  folderIdRef,
  onToggleExpanded,
  onToggleAttachments,
  onToggleToIds,
  adaptive,
  desktopMenu,
  actionsOpen,
  focused,
  focusHost,
  setFocusedId,
  readerOffsets,
  onCompose,
  onRowActionsClick,
  onAttachmentAction,
  onDragStart,
  onDragEnd
}: MessageRowProps) {
  const { t } = useTranslation();
  const regionId = `message-body-${msg.id}`;
  const attachmentCount = (msg.attachments?.length ?? 0) + (msg.inlineImages?.length ?? 0);

  const [showAll, setShowAll] = useState(false);
  const visibleCount = adaptive && !showAll ? 3 : attachmentCount;
  const filesOpen = expandedAttachmentIds.has(msg.id);
  const pane = useReaderScroll(msg.id, adaptive && isOpen, focused, filesOpen, readerOffsets);
  const focusButton = useRef<HTMLButtonElement>(null);
  const inlineReader = useRef<HTMLDivElement>(null);
  const savedHeight = useRef(0);
  const previousFocus = useRef(false);
  useLayoutEffect(() => {
    if (previousFocus.current !== focused) focusButton.current?.focus({ preventScroll: true });
    previousFocus.current = focused;
  }, [focused]);

  const senderEmail = msg.fromRaw?.[0]?.email;
  const domain = senderEmail ? normalizeBimiDomainKey(senderEmail) : null;
  const logoUrl = domain ? bimiLogos.get(domain) : null;

  const content = (
    <>
      {attachmentCount > 0 && (
        <div
          id={`attachments-${msg.id}`}
          className={styles.attachments}
          aria-label={t("mail.attachments")}
          hidden={!expandedAttachmentIds.has(msg.id)}
        >
          {msg.attachments.length > 0 && (
            <>
              <div className={styles.attachmentSectionTitle}>{t("mail.attachments")}</div>
              {msg.attachments.slice(0, visibleCount).map((a) => (
                <button
                  key={a.id}
                  type="button"
                  className={styles.attachmentChip}
                  title={t("mail.attachmentActions")}
                  aria-label={t("mail.attachmentActionsName", { name: a.name })}
                  onClick={() => onAttachmentAction(a)}
                >
                  <span className={styles.attachmentName}>{a.name}</span>
                  <span className={styles.attachmentSize}>{formatBytes(a.sizeBytes)}</span>
                </button>
              ))}
            </>
          )}

          {msg.inlineImages.length > 0 && visibleCount > msg.attachments.length && (
            <>
              <div className={styles.attachmentSectionTitle}>{t("mail.inlineImages")}</div>
              {msg.inlineImages.slice(0, visibleCount - msg.attachments.length).map((a) => (
                <button
                  key={a.id}
                  type="button"
                  className={styles.attachmentChip}
                  title={t("mail.attachmentActions")}
                  aria-label={t("mail.attachmentActionsName", { name: a.name })}
                  onClick={() => onAttachmentAction(a)}
                >
                  <span className={styles.attachmentName}>{a.name}</span>
                  <span className={styles.attachmentSize}>{formatBytes(a.sizeBytes)}</span>
                </button>
              ))}
            </>
          )}
          {adaptive && attachmentCount > 3 && (
            <button
              className={styles.readerButton}
              type="button"
              aria-expanded={showAll}
              onClick={() => setShowAll(!showAll)}
            >
              {showAll ? t("mail.showFewerFiles") : t("mail.showMoreFiles", { count: attachmentCount - 3 })}
            </button>
          )}
        </div>
      )}

      {bodyLoading ? (
        <div className={styles.bodyLoading} aria-live="polite">
          <LoaderCircle className={`${styles.icon} ${styles.spinner}`} aria-hidden="true" />
          {t("mail.loadingMessage")}
        </div>
      ) : bodyError ? (
        <div className={styles.errorState} role="alert">
          {bodyError}
        </div>
      ) : (
        <div className={styles.emailBody}>
          <SafeEmailViewer htmlContent={msg.html ?? ""} textContent={msg.text ?? ""} />
        </div>
      )}
    </>
  );
  const reader = (
    <div
      ref={inlineReader}
      id={regionId}
      data-focused={focused}
      onKeyDown={(event) => {
        if (focused && event.key === "Escape" && !actionsOpen) {
          event.stopPropagation();
          setFocusedId(null);
        }
      }}
      data-testid={regionId}
      className={`${styles.expanded} ${isOpen ? styles.expandedOpen : ""}`}
      role="region"
      aria-label={t("mail.messageRegion", { subject: msg.subject })}
      aria-hidden={!isOpen}
      {...(!isOpen ? ({ inert: "" } as unknown as HTMLAttributes<HTMLDivElement>) : {})}
    >
      {focused && <strong className={styles.focusSubject}>{msg.subject}</strong>}
      <div className={styles.expandedMeta}>
        <div>
          <span className={styles.metaLabel}>{t("mail.from")}:</span> {msg.from}
        </div>
        <div>
          <span className={styles.metaLabel}>{t("mail.received")}:</span> {new Date(msg.receivedAt).toLocaleString()}
        </div>
      </div>

      <div className={styles.expandedSecondRow}>
        <button
          type="button"
          className={styles.toLineButton}
          aria-expanded={expandedToIds.has(msg.id)}
          title={t(expandedToIds.has(msg.id) ? "mail.hideFullToHeader" : "mail.showFullToHeader")}
          onClick={() => onToggleToIds(msg.id)}
        >
          <span className={styles.metaLabel}>{t("mail.to")}:</span> {msg.to?.trim() ? msg.to : t("mail.noRecipients")}
        </button>
        <div className={styles.downloadRow}>
          {adaptive && isOpen && (
            <button
              type="button"
              className={styles.readerButton}
              ref={focusButton}
              aria-label={t(focused ? "mail.exitFocus" : "mail.enterFocus")}
              title={t(focused ? "mail.exitFocus" : "mail.enterFocus")}
              onClick={() => {
                if (!focused) savedHeight.current = inlineReader.current?.getBoundingClientRect().height ?? 0;
                setFocusedId(focused ? null : msg.id);
              }}
            >
              {focused ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            </button>
          )}
          {focused && (
            <button
              type="button"
              className={styles.readerButton}
              aria-expanded={actionsOpen}
              aria-haspopup={desktopMenu ? "menu" : "dialog"}
              aria-label={t("mail.moreActions")}
              onClick={(event) => onRowActionsClick(msg.id, event.currentTarget)}
            >
              <MoreHorizontal size={18} />
            </button>
          )}
          {attachmentCount > 0 && (
            <button
              type="button"
              className={styles.attachmentsToggle}
              aria-label={t("mail.toggleAttachmentsSubject", { subject: msg.subject })}
              aria-expanded={expandedAttachmentIds.has(msg.id)}
              aria-controls={`attachments-${msg.id}`}
              title={t("mail.toggleAttachments")}
              onClick={() => onToggleAttachments(msg.id)}
            >
              <Paperclip className={styles.icon} aria-hidden="true" />
              <span className={styles.attachmentSummary}>
                {t("mail.attachmentSummary", { count: attachmentCount })}
              </span>
              <span className={styles.attachmentsToggleLabel}>{t("mail.attachments")}</span>
              <span className={styles.attachmentsToggleCount}>{attachmentCount}</span>
              {expandedAttachmentIds.has(msg.id) ? (
                <ChevronDown className={`${styles.icon} ${styles.attachmentsToggleChevron}`} aria-hidden="true" />
              ) : (
                <ChevronRight className={`${styles.icon} ${styles.attachmentsToggleChevron}`} aria-hidden="true" />
              )}
            </button>
          )}
        </div>
      </div>

      {adaptive ? (
        <>
          <div className={styles.readerViewport}>
            <div
              className={styles.readerScroll}
              ref={pane}
              tabIndex={isOpen ? 0 : -1}
              role="group"
              aria-label={t("mail.messageRegion", { subject: msg.subject })}
            >
              <div className={styles.readerContent}>{content}</div>
            </div>
            <div className={styles.readerShade} aria-hidden="true" />
          </div>
          {isOpen && (
            <div className={styles.readerFooter}>
              <button type="button" className={styles.readerButton} onClick={() => onCompose(msg, "reply")}>
                <Reply size={16} />
                {t("mail.reply")}
              </button>
              <button type="button" className={styles.readerButton} onClick={() => onCompose(msg, "forward")}>
                <Forward size={16} />
                {t("mail.forward")}
              </button>
            </div>
          )}
        </>
      ) : (
        content
      )}
    </div>
  );

  return (
    <div className={`${styles.rowGroup} ${isOpen ? styles.rowGroupOpen : ""}`}>
      <div
        className={`${styles.row} ${canDragEmails ? styles.rowDraggable : ""} ${isOpen ? styles.rowOpen : ""}`}
        role="button"
        tabIndex={0}
        aria-expanded={isOpen}
        aria-controls={regionId}
        aria-label={t("mail.openMessage", { subject: msg.subject })}
        draggable={canDragEmails}
        onDragStart={(e) => {
          if (!canDragEmails) return;
          onDragStart(msg.id, folderIdRef.current);
          e.dataTransfer.setData("application/x-duckwebmail-email", msg.id);
          e.dataTransfer.effectAllowed = "move";
        }}
        onDragEnd={() => {
          if (!canDragEmails) return;
          onDragEnd();
        }}
        onClick={() => onToggleExpanded(msg.id)}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onToggleExpanded(msg.id);
          }
        }}
      >
        <div className={styles.rowGrid}>
          <div className={styles.bimi} data-col="icon" aria-hidden="true" title="BIMI">
            {logoUrl ? (
              <img src={logoUrl} alt="" className={styles.bimiLogo} />
            ) : (
              getBimiInitial(formatSenderForList(msg.fromRaw) || msg.from)
            )}
          </div>
          <div className={`${styles.from} ${msg.unread ? styles.unreadText : ""}`} data-col="from">
            {formatSenderForList(msg.fromRaw) || "(no sender)"}
          </div>
          <div className={styles.summary} data-col="subject">
            <span className={`${styles.subject} ${msg.unread ? styles.unreadText : ""}`}>{msg.subject}</span>
            {msg.preview && (
              <>
                <span className={styles.summarySep}> — </span>
                <span className={styles.preview}>{msg.preview}</span>
              </>
            )}
          </div>
          <div
            className={`${styles.rightCell} ${isOpen ? styles.rightCellExpanded : ""}`}
            data-col="date"
            onClick={(e) => e.stopPropagation()}
          >
            <div className={styles.rightMeta}>
              {msg.hasAttachments && (
                <div
                  className={styles.attachmentIndicator}
                  aria-label={t("mail.hasAttachments")}
                  title={t("mail.hasAttachments")}
                >
                  <Paperclip className={styles.icon} aria-hidden="true" />
                </div>
              )}
              <div className={styles.date} title={new Date(msg.receivedAt).toLocaleString()}>
                {formatListArrivalTime(msg.receivedAt)}
              </div>
              <button
                type="button"
                className={`${styles.iconButton} ${styles.moreButton}`}
                aria-label={t("mail.moreActionsSubject", { subject: msg.subject })}
                title={desktopMenu ? undefined : t("mail.moreActions")}
                aria-haspopup={desktopMenu ? "menu" : "dialog"}
                aria-expanded={actionsOpen}
                onClick={(event) => onRowActionsClick(msg.id, event.currentTarget)}
              >
                <MoreHorizontal className={styles.icon} aria-hidden="true" />
              </button>
            </div>
            <button
              type="button"
              className={styles.mobileActionButton}
              aria-label={t("mail.moreActionsSubject", { subject: msg.subject })}
              title={t("mail.moreActions")}
              onClick={(event) => onRowActionsClick(msg.id, event.currentTarget)}
            >
              <MoreHorizontal className={styles.icon} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {focused && focusHost.current ? (
        <>
          <div style={{ height: savedHeight.current }} />
          {createPortal(reader, focusHost.current)}
        </>
      ) : (
        reader
      )}
    </div>
  );
});
