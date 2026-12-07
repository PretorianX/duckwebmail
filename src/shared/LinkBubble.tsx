import { useEffect, useState } from "react";
import { ExternalLink, Link2Off, Pencil } from "lucide-react";
import { useTranslation } from "react-i18next";

import styles from "./composeEditor.module.css";

type Props = {
  href: string;
  top: number;
  left: number;
  editOnOpen?: boolean;
  onOpen: () => void;
  onApply: (href: string) => void;
  onRemove: () => void;
  onClose: () => void;
};

export function LinkBubble({ href, top, left, editOnOpen = false, onOpen, onApply, onRemove, onClose }: Props) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState(editOnOpen);
  const [draft, setDraft] = useState(href);

  useEffect(() => {
    setDraft(href);
  }, [href]);

  useEffect(() => {
    setEditing(editOnOpen);
  }, [editOnOpen, href]);

  return (
    <div
      className={styles.linkBubble}
      style={{ top, left }}
      role="menu"
      aria-label={t("compose.editor.linkActions")}
      onPointerDown={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      <button
        type="button"
        className={styles.toolButton}
        title={t("compose.editor.openLink")}
        aria-label={t("compose.editor.openLink")}
        onClick={onOpen}
      >
        <ExternalLink className={styles.icon} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={styles.toolButton}
        title={t("compose.editor.editLink")}
        aria-label={t("compose.editor.editLink")}
        onClick={() => setEditing(true)}
      >
        <Pencil className={styles.icon} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={styles.toolButton}
        title={t("compose.editor.removeLink")}
        aria-label={t("compose.editor.removeLink")}
        onClick={onRemove}
      >
        <Link2Off className={styles.icon} aria-hidden="true" />
      </button>
      {editing ? (
        <form
          className={styles.linkEdit}
          onSubmit={(event) => {
            event.preventDefault();
            onApply(draft.trim());
            onClose();
          }}
        >
          <input
            className={styles.linkInput}
            aria-label={t("compose.editor.enterLinkUrl")}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
          />
        </form>
      ) : null}
    </div>
  );
}
