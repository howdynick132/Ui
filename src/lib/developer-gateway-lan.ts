import os from "node:os";
import { isPrivateOrLocalIp } from "@/lib/private-network";

function ipv4ToUint32(ip: string): number | null {
  const parts = ip.trim().split(".");
  if (parts.length !== 4) return null;
  let n = 0;
  for (const p of parts) {
    const x = parseInt(p, 10);
    if (!Number.isFinite(x) || x < 0 || x > 255) return null;
    n = ((n << 8) | x) >>> 0;
  }
  return n >>> 0;
}

function netmaskStringToUint32(mask: string): number | null {
  return ipv4ToUint32(mask);
}

/** When the OS omits netmask, assume common private CIDRs (best-effort). */
function inferIpv4NetmaskUint32(addr: number): number {
  const first = addr >>> 24;
  if (first === 10) return 0xff000000; // 10.0.0.0/8
  if (first === 192) return 0xffffff00; // assume 192.168.x.0/24
  const second = (addr >>> 16) & 0xff;
  if (first === 172 && second >= 16 && second <= 31) return 0xfff00000; // 172.16.0.0/12
  if (first === 169 && second === 254) return 0xffff0000; // 169.254.0.0/16 link-local
  return 0xffffffff;
}

/**
 * True when `clientIpv4` shares an IPv4 broadcast domain with this host’s
 * non-loopback interfaces (using each interface’s netmask, or inferred masks).
 * Loopback clients (127.0.0.0/8) are always allowed.
 */
export function isIpv4SameBroadcastDomainAsLocalInterfaces(clientIpv4: string): boolean {
  const client = ipv4ToUint32(clientIpv4);
  if (client === null) return false;
  if ((client >>> 24) === 127) return true;

  const ifaces = os.networkInterfaces();
  for (const list of Object.values(ifaces)) {
    if (!list) continue;
    for (const ni of list) {
      if (ni.family !== "IPv4" || ni.internal) continue;
      const addr = ipv4ToUint32(ni.address);
      if (addr === null) continue;
      const mask =
        ni.netmask && ni.netmask.length > 0
          ? netmaskStringToUint32(ni.netmask)
          : inferIpv4NetmaskUint32(addr);
      if (mask === null) continue;
      if ((client & mask) === (addr & mask)) return true;
    }
  }
  return false;
}

/** Strip zone id (e.g. fe80::1%en0) and IPv4-mapped IPv6 wrapper. */
export function normalizeClientIpForGateway(raw: string | null): string | null {
  if (raw == null) return null;
  let s = raw.trim();
  if (!s) return null;
  if (s.startsWith("::ffff:")) s = s.slice(7);
  const pct = s.indexOf("%");
  if (pct >= 0) s = s.slice(0, pct);
  return s || null;
}

/**
 * Developer Ollama HTTP gateway: allow only clients on this machine’s LAN
 * (IPv4: same subnet as a local interface; IPv6: private / loopback ranges).
 */
export function isDeveloperOllamaGatewayLanClient(rawIp: string | null): boolean {
  const ip = normalizeClientIpForGateway(rawIp);
  if (!ip) return false;
  if (ip.includes(":")) {
    return isPrivateOrLocalIp(ip);
  }
  return isIpv4SameBroadcastDomainAsLocalInterfaces(ip);
}
