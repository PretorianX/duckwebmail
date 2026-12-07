const WS_AUTH_COOKIE = "dwm_ws";

/** Cookie token for the WebSocket handshake. The password stays out of the URL. */
export function wsAuthCookieValue(authHeader: string): string {
  const prefix = "Basic ";
  if (!authHeader.startsWith(prefix) || authHeader.length <= prefix.length) {
    throw new Error("WebSocket auth requires a Basic credential");
  }
  return `Basic_${authHeader.slice(prefix.length)}`;
}

export function applyWsAuthCookie(authHeader: string): void {
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${WS_AUTH_COOKIE}=${wsAuthCookieValue(authHeader)}; Path=/jmap; SameSite=Strict; Max-Age=300${secure}`;
}

export function expireWsAuthCookie(): void {
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${WS_AUTH_COOKIE}=; Path=/jmap; SameSite=Strict; Max-Age=0${secure}`;
}
