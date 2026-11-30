export type TrashMailboxRef = {
  id: string;
  name: string;
  role?: string | null;
};

/** Resolve the trash mailbox id from a mailbox list (role first, then common names). */
export function resolveTrashMailboxId(mailboxes: TrashMailboxRef[]): string | null {
  const byRole = mailboxes.find((m) => (m.role ?? "").toLowerCase() === "trash");
  if (byRole?.id) return byRole.id;

  const names = new Set(["trash", "deleted items", "deleted", "bin"]);
  const byName = mailboxes.find((m) => names.has(m.name.trim().toLowerCase()));
  return byName?.id ?? null;
}

export type MessageDeleteAction = "move" | "destroy";

/** Decide whether Delete should move to trash or permanently destroy. */
export function chooseMessageDeleteAction(params: {
  folderId: string;
  trashMailboxId: string | null;
}): MessageDeleteAction {
  if (!params.trashMailboxId || params.folderId === params.trashMailboxId) return "destroy";
  return "move";
}
