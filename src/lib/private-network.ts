/** Hostname is localhost or RFC1918-style private (used for URL validation). */
export function isPrivateOrLocalHost(hostname: string): boolean {
  if (hostname === "host.docker.internal") return true;
  if (hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1") return true;
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(hostname)) return true;
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(hostname)) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}$/.test(hostname)) return true;
  return false;
}

/** Best-effort: first IP from X-Forwarded-For, then X-Real-IP. */
export function getClientIpFromRequest(req: Request): string | null {
  const xff = req.headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first;
  }
  const real = req.headers.get("x-real-ip")?.trim();
  if (real) return real;
  return null;
}

/** IPv4 / IPv6 loopback and private ranges (LAN-only gateway checks). */
export function isPrivateOrLocalIp(ip: string): boolean {
  const s = ip.trim();
  if (!s) return false;
  if (s === "::1") return true;
  if (s.startsWith("::ffff:")) {
    return isPrivateOrLocalIp(s.slice(7));
  }
  if (s.startsWith("127.")) return true;
  if (s.startsWith("10.")) return true;
  if (s.startsWith("192.168.")) return true;
  const m = /^172\.(\d+)\./.exec(s);
  if (m) {
    const second = Number(m[1]);
    if (second >= 16 && second <= 31) return true;
  }
  // IPv6 unique local (fc00::/7)
  if (/^f[cd][0-9a-f]{2}:/i.test(s)) return true;
  // IPv6 link-local (same-L2 segment; not routed over the internet)
  if (/^fe80:/i.test(s)) return true;
  return false;
}
