export const DEFAULT_COLLECTION_NAME = "Main";

const STOCK_DEFAULT_NAMES = new Set([
  "calendar",
  "address book",
  "contacts",
  "personal",
  "default",
  "stalwart"
]);

export interface DefaultCollectionCandidate {
  id: string;
  name: string;
  kind: string;
  writable?: boolean;
  isDefault?: boolean;
}

export function defaultCollectionRenameId(
  items: DefaultCollectionCandidate[],
  accountDisplayName: string
): string | null {
  const markedDefault = items.find((item) => item.isDefault === true);
  if (markedDefault) {
    return shouldRename(markedDefault) ? markedDefault.id : null;
  }

  const stockNamed = items.filter(
    (item) =>
      item.kind === "personal" &&
      item.writable !== false &&
      hasServerDefaultName(item.name, accountDisplayName)
  );
  if (stockNamed.length !== 1) return null;
  const only = stockNamed[0];
  return shouldRename(only) ? only.id : null;
}

function shouldRename(item: DefaultCollectionCandidate): boolean {
  if (item.kind === "subscription") return false;
  if (item.writable === false) return false;
  return item.name.trim() !== DEFAULT_COLLECTION_NAME;
}

function hasServerDefaultName(name: string, accountDisplayName: string): boolean {
  const normalized = name.trim().toLowerCase();
  if (STOCK_DEFAULT_NAMES.has(normalized)) return true;
  const accountName = accountDisplayName.trim().toLowerCase();
  return accountName !== "" && normalized === accountName;
}
