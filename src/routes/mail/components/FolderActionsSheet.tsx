import { useTranslation } from "react-i18next";
import {
  Pencil,
  Plus,
  Trash2
} from "lucide-react";
import type { Folder } from "../types";
import styles from "../../mail.module.css";

type FolderActionsSheetProps = {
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
          <button
            type="button"
            className={styles.sheetClose}
            aria-label={t("common.close")}
            onClick={onClose}
          >
            ×
          </button>
        </div>
        <div className={styles.sheetBody}>
          <button
            className={styles.actionMenuItem}
            type="button"
            onClick={() => {
              onClose();
              onCreateSubfolder(folder.id);
            }}
          >
            <span className={styles.actionMenuItemRow}>
              <Plus className={styles.icon} aria-hidden="true" />
              {t("mail.newSubfolder")}
            </span>
          </button>

          {canManageFolder ? (
            <>
              <button
                className={styles.actionMenuItem}
                type="button"
                onClick={() => {
                  onClose();
                  onRename(folder.id);
                }}
              >
                <span className={styles.actionMenuItemRow}>
                  <Pencil className={styles.icon} aria-hidden="true" />
                  {t("mail.rename")}
                </span>
              </button>

              <button
                className={`${styles.actionMenuItem} ${styles.actionMenuItemDanger}`}
                type="button"
                disabled={hasChildren}
                title={
                  hasChildren
                    ? t("mail.deleteSubfoldersFirst")
                    : t("mail.deleteFolder")
                }
                onClick={() => {
                  onClose();
                  onDelete(folder.id);
                }}
              >
                <span className={styles.actionMenuItemRow}>
                  <Trash2 className={styles.icon} aria-hidden="true" />
                  {t("common.delete")}
                </span>
              </button>

            </>
          ) : null}

          <hr className={styles.actionMenuDivider} />

          <button
            className={styles.actionMenuItem}
            type="button"
            onClick={() => {
              onClose();
              onCreateRootFolder();
            }}
          >
            <span className={styles.actionMenuItemRow}>
              <Plus className={styles.icon} aria-hidden="true" />
              {t("mail.newFolderRoot")}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
