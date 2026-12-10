import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { mailboxChanges, getMailboxes, type JmapMailbox } from "../../../jmap/mailbox";
import { getServerState } from "../../../jmap/stateTracker";
import type { Folder, FolderIndex } from "../types";
import { sortMailboxes, toFolder, pickDefaultFolderId, buildFolderIndex, buildFolderOptions, computeVisibleFolders } from "../utils";

type Auth = {
  session: { apiUrl: string };
  authHeader: string;
  accountId: string;
} | null;

export function useMailboxes(auth: Auth) {
  const [mailboxesLoading, setMailboxesLoading] = useState(false);
  const [mailboxesError, setMailboxesError] = useState<string | null>(null);
  const [mailboxes, setMailboxes] = useState<JmapMailbox[]>([]);
  const [folderId, setFolderId] = useState<string>("");
  const [openFolderIds, setOpenFolderIds] = useState<Set<string>>(() => new Set());
  const [folderQuery, setFolderQuery] = useState("");

  const mailboxById = useMemo(() => new Map(mailboxes.map((m) => [m.id, m])), [mailboxes]);
  const folders: Folder[] = useMemo(() => mailboxes.map(toFolder), [mailboxes]);
  const folderIndex: FolderIndex = useMemo(() => buildFolderIndex(folders), [folders]);
  const folderOptions = useMemo(() => buildFolderOptions(folderIndex.childrenByParent), [folderIndex.childrenByParent]);

  const selectedMailbox = useMemo(() => mailboxById.get(folderId) ?? null, [folderId, mailboxById]);
  const folder = useMemo(() => {
    const selected = folderIndex.byId.get(folderId);
    if (selected) return selected;
    const first = folders[0];
    return first ?? { id: "", name: "Folders", unread: 0, parentId: null };
  }, [folderId, folderIndex.byId, folders]);

  const { visibleFolderIds, autoExpandFolderIds } = useMemo(
    () => computeVisibleFolders(folderQuery, folders, folderIndex),
    [folderQuery, folders, folderIndex]
  );

  const effectiveOpenFolderIds = useMemo(() => {
    if (!visibleFolderIds) return openFolderIds;
    const next = new Set(openFolderIds);
    for (const id of autoExpandFolderIds) next.add(id);
    return next;
  }, [autoExpandFolderIds, openFolderIds, visibleFolderIds]);

  const mailboxesRef = useRef(mailboxes);
  mailboxesRef.current = mailboxes;

  const loadMailboxes = useCallback(async (opts?: { force?: boolean; silent?: boolean }) => {
    if (!auth) return;
    const silent = opts?.silent === true;
    if (!silent) {
      setMailboxesError(null);
      setMailboxesLoading(true);
    }
    try {
      const res = await getMailboxes({
        apiUrl: auth.session.apiUrl,
        authHeader: auth.authHeader,
        accountId: auth.accountId,
        force: opts?.force
      });
      const sorted = [...res.mailboxes].sort(sortMailboxes);
      setMailboxes(sorted);
      if (silent) setMailboxesError(null);
    } catch (err) {
      if (!silent) {
        setMailboxesError(err instanceof Error ? err.message : "Failed to load folders");
        setMailboxes([]);
      }
    } finally {
      if (!silent) setMailboxesLoading(false);
    }
  }, [auth]);

  const syncMailboxesDelta = useCallback(async () => {
    if (!auth) return;
    const sinceState = getServerState(auth.session.apiUrl, auth.accountId, "Mailbox");
    if (!sinceState) {
      await loadMailboxes({ force: true, silent: true });
      return;
    }
    try {
      const changes = await mailboxChanges({
        apiUrl: auth.session.apiUrl,
        authHeader: auth.authHeader,
        accountId: auth.accountId,
        sinceState
      });
      if (changes.hasMoreChanges) {
        await loadMailboxes({ force: true, silent: true });
        return;
      }
      const next = new Map(mailboxesRef.current.map((mailbox) => [mailbox.id, mailbox]));
      for (const mailbox of changes.changedMailboxes) next.set(mailbox.id, mailbox);
      for (const id of changes.destroyed) next.delete(id);
      const sorted = [...next.values()].sort(sortMailboxes);
      setMailboxes(sorted);
      if (changes.destroyed.length > 0) {
        setFolderId((prev) => {
          if (!prev || !changes.destroyed.includes(prev)) return prev;
          return pickDefaultFolderId(sorted) ?? "";
        });
      }
    } catch {
      await loadMailboxes({ force: true, silent: true });
    }
  }, [auth, loadMailboxes]);

  const toggleFolderOpen = useCallback((id: string) => {
    setOpenFolderIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  // Initial load
  useEffect(() => {
    void loadMailboxes();
  }, [loadMailboxes]);

  // Set default folder after mailboxes load
  useEffect(() => {
    if (mailboxesLoading) return;
    if (mailboxes.length === 0) return;
    setFolderId((prev) => {
      if (prev && mailboxes.some((m) => m.id === prev)) return prev;
      return pickDefaultFolderId(mailboxes) ?? prev;
    });
  }, [mailboxes, mailboxesLoading]);

  // Auto-expand inbox and archive
  useEffect(() => {
    if (mailboxesLoading) return;
    if (mailboxes.length === 0) return;
    const byRole = (role: string) => mailboxes.find((m) => (m.role ?? "").toLowerCase() === role)?.id ?? null;
    const inboxId = byRole("inbox");
    const archiveId = byRole("archive");
    setOpenFolderIds((prev) => {
      const next = new Set(prev);
      if (inboxId) next.add(inboxId);
      if (archiveId) next.add(archiveId);
      return next;
    });
  }, [mailboxes, mailboxesLoading]);

  return {
    mailboxes,
    mailboxesLoading,
    mailboxesError,
    mailboxById,
    folders,
    folderIndex,
    folderOptions,
    folderId,
    setFolderId,
    folder,
    selectedMailbox,
    openFolderIds,
    setOpenFolderIds,
    effectiveOpenFolderIds,
    folderQuery,
    setFolderQuery,
    visibleFolderIds,
    toggleFolderOpen,
    loadMailboxes,
    syncMailboxesDelta
  };
}

