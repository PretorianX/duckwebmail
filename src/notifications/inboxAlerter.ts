export type InboxSnapshot = {
  ids: readonly string[];
};

export function createInboxAlerter(deps: {
  loadInboxIds: () => Promise<readonly string[]>;
  loadMessages: (ids: readonly string[]) => Promise<readonly { id: string }[]>;
  showMessages: (messages: readonly { id: string }[]) => void;
}) {
  let seeded = false;
  const seen = new Set<string>();

  async function onMailChanged(): Promise<void> {
    const ids = await deps.loadInboxIds();
    if (!seeded) {
      for (const id of ids) seen.add(id);
      seeded = true;
      return;
    }
    const fresh = ids.filter((id) => id && !seen.has(id));
    for (const id of fresh) seen.add(id);
    if (fresh.length === 0) return;
    const messages = await deps.loadMessages(fresh);
    deps.showMessages(messages);
  }

  return { onMailChanged };
}
