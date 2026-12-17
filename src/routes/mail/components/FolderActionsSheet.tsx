import { Fragment } from "react";
import { AnchoredActionMenu } from "./AnchoredActionMenu";
import { useTranslation } from "react-i18next";
import { Pencil, Plus, Trash2 } from "lucide-react";
import type { Folder } from "../types";
import styles from "../../mail.module.css";

type FolderActionsSheetProps = {
  anchor: HTMLButtonElement | null;
  folder: Folder;
  isSystemFolder: boolean;
  hasChildren: boolean;
  onClose: () => void;
  onCreateSubfolder: (parentId: string) => void;
  onRename: (id: string) => void;
  onDelete: (id: string) => void;
  onCreateRootFolder: () => void;
};

export function FolderActionsSheet({
  anchor,
  folder,
  isSystemFolder,
  hasChildren,
  onClose,
  onCreateSubfolder,
  onRename,
  onDelete,
  onCreateRootFolder
}: FolderActionsSheetProps) {
  const { t } = useTranslation();
  const canManageFolder = !isSystemFolder;

  const subfolder = { label: t("mail.newSubfolder"), Icon: Plus, run: () => onCreateSubfolder(folder.id) };
  const root = { label: t("mail.newFolderRoot"), Icon: Plus, run: onCreateRootFolder };
  const manage = canManageFolder
    ? [
        { label: t("mail.rename"), Icon: Pencil, run: () => onRename(folder.id) },
        {
          label: t("common.delete"),
          Icon: Trash2,
          run: () => onDelete(folder.id),
          danger: true,
          disabled: hasChildren,
          title: t(hasChildren ? "mail.deleteSubfoldersFirst" : "mail.deleteFolder")
        }
      ]
    : [];
  const actions: Array<{
    label: string;
    Icon: typeof Plus;
    run: () => void;
    disabled?: boolean;
    danger?: boolean;
    title?: string;
  }> = anchor ? [subfolder, root, ...manage] : [subfolder, ...manage, root];
  const items = actions.map(({ label, Icon, run, disabled, title, danger }, index) => (
    <Fragment key={label}>
      {!anchor && index === actions.length - 1 && <hr className={styles.actionMenuDivider} />}
      <button
        type="button"
        role={anchor ? "menuitem" : undefined}
        className={
          anchor
            ? styles.sendMenuItem
            : danger
              ? `${styles.actionMenuItem} ${styles.actionMenuItemDanger}`
              : styles.actionMenuItem
        }
        disabled={disabled}
        title={title}
        onClick={() => {
          onClose();
          run();
        }}
      >
        <span className={anchor ? styles.sendMenuItemRow : styles.actionMenuItemRow}>
          <Icon className={styles.icon} aria-hidden="true" />
          {label}
        </span>
      </button>
    </Fragment>
  ));
  if (anchor) {
    return (
      <AnchoredActionMenu label={t("mail.folderActions")} anchor={anchor} onClose={onClose}>
        {items}
      </AnchoredActionMenu>
    );
  }

  return (
    <div
      className={styles.sheetOverlay}
      role="dialog"
      aria-modal="true"
      aria-label={t("mail.folderActions")}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={styles.sheet} role="document">
        <div className={styles.sheetHeader}>
          <div className={styles.sheetHeaderText}>
            <div className={styles.sheetTitle}>{t("mail.folderActions")}</div>
            <div className={styles.sheetSubtitle} title={folder.name}>
              {folder.name}
            </div>
          </div>
          <button type="button" className={styles.sheetClose} aria-label={t("common.close")} onClick={onClose}>
            ×
          </button>
        </div>
        <div className={styles.sheetBody}>{items}</div>
      </div>
    </div>
  );
}
