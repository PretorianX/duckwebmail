export type NotificationGate = {
  enabled: boolean;
  permission: string;
  documentHidden: boolean;
  windowFocused: boolean;
};

export function shouldShowSystemNotification(state: {
  documentHidden: boolean;
  windowFocused: boolean;
}): boolean {
  return state.documentHidden || !state.windowFocused;
}

export function canShowNotification(state: NotificationGate): boolean {
  if (!state.enabled) return false;
  if (state.permission !== "granted") return false;
  return shouldShowSystemNotification(state);
}
