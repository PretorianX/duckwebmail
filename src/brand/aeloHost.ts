export function isAeloMailHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/\.$/, "");
  if (host === "localhost" || host === "127.0.0.1") return true;
  if (host === "aelomail.com" || host.endsWith(".aelomail.com")) return true;
  if (host === "aelo.email" || host.endsWith(".aelo.email")) return true;
  return false;
}
