const WS_AUTH_COOKIE = "dwm_ws";

function hasUnsafeCookieChar(token: string): boolean {
  for (const char of token) {
    const code = char.charCodeAt(0);
    if (code <= 0x20 || code === 0x7f || char === ";" || /\s/u.test(char)) return true;
  }
  return false;
}

/** Cookie token for the WebSocket handshake. The password stays out of the URL. */
export function wsAuthCookieValue(authHeader: string): string {
  const prefix = "Basic ";
  if (!authHeader.startsWith(prefix) || authHeader.length <= prefix.length) {
    throw new Error("WebSocket auth requires a Basic credential");
  }
  const token = authHeader.slice(prefix.length);
  if (hasUnsafeCookieChar(token)) {
    throw new Error("WebSocket auth token contains an unsafe character");
  }
  return `Basic_${token}`;
}

function secureSuffix(): string {
  return window.location.protocol === "https:" ? "; Secure" : "";
}

export function applyWsAuthCookie(authHeader: string): void {
  const value = wsAuthCookieValue(authHeader);
  document.cookie = `${WS_AUTH_COOKIE}=${value}; Max-Age=60; Path=/jmap; SameSite=Strict${secureSuffix()}`;
}

export function expireWsAuthCookie(): void {
  document.cookie = `${WS_AUTH_COOKIE}=; Max-Age=0; Path=/jmap; SameSite=Strict${secureSuffix()}`;
}
