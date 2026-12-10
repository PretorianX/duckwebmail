/**
 * Per-account JMAP state tokens.
 * Map keys stay strings, so prototype names cannot pollute objects.
 */

const MAX_LOCAL_MUTATION_STATES = 20;

interface StateSlot {
  serverState?: string;
  localStates: string[];
}

const slots = new Map<string, StateSlot>();

function slotKey(apiUrl: string, accountId: string, dataType: string): string {
  return `${apiUrl}|${accountId}|${dataType}`;
}

function slotFor(apiUrl: string, accountId: string, dataType: string): StateSlot {
  const key = slotKey(apiUrl, accountId, dataType);
  let slot = slots.get(key);
  if (!slot) {
    slot = { localStates: [] };
    slots.set(key, slot);
  }
  return slot;
}

export function recordServerState(apiUrl: string, accountId: string, dataType: string, state: string): void {
  slotFor(apiUrl, accountId, dataType).serverState = state;
}

export function getServerState(apiUrl: string, accountId: string, dataType: string): string | undefined {
  return slots.get(slotKey(apiUrl, accountId, dataType))?.serverState;
}

export function recordLocalMutationState(apiUrl: string, accountId: string, dataType: string, newState: string): void {
  const localStates = slotFor(apiUrl, accountId, dataType).localStates;
  const existing = localStates.indexOf(newState);
  if (existing >= 0) localStates.splice(existing, 1);
  localStates.push(newState);
  if (localStates.length > MAX_LOCAL_MUTATION_STATES) localStates.shift();
}

export function isSelfEcho(
  apiUrl: string,
  accountId: string,
  dataType: string,
  incomingState: string | undefined
): boolean {
  if (typeof incomingState !== "string") return false;
  const localStates = slots.get(slotKey(apiUrl, accountId, dataType))?.localStates;
  if (!localStates) return false;
  return localStates.includes(incomingState);
}

export function clearAccountStates(apiUrl: string, accountId: string): void {
  const prefix = `${apiUrl}|${accountId}|`;
  for (const key of slots.keys()) {
    if (key.startsWith(prefix)) slots.delete(key);
  }
}

export function clearAllStates(): void {
  slots.clear();
}
