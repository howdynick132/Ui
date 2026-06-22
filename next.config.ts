import type { NextConfig } from "next";

/**
 * Next.js dev mode blocks cross-origin access to /_next/* and HMR WebSockets.
 * Opening the app via a LAN IP (e.g. http://192.168.1.159:9090) otherwise
 * leaves the client stuck loading. Wildcards follow the same rules as
 * allowedDevOrigins (dot-separated segments; * matches one label).
 */
const fromEnv =
  process.env.ALLOWED_DEV_ORIGINS?.split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean) ?? [];

const nextConfig: NextConfig = {
  experimental: {
    optimizePackageImports: [
      "react-markdown",
      "remark-gfm",
      "remark-math",
      "rehype-katex",
      "katex",
    ],
  },
  compiler: {
    removeConsole:
      process.env.NODE_ENV === "production" ? { exclude: ["error", "warn"] } : false,
  },
  allowedDevOrigins: [
    "localhost",
    "127.0.0.1",
    // Cloudflare Tunnel hosts (quick tunnels and common named tunnel domains)
    "*.trycloudflare.com",
    "*.cfargotunnel.com",
    // Typical private LANs when the browser’s host is an IPv4 address
    "192.168.*.*",
    "10.*.*.*",
    "172.*.*.*",
    "100.*.*.*", // e.g. Tailscale / some CGNAT ranges
    // Optional: comma-separated extra hosts in .env, e.g. mymachine.local
    ...fromEnv,
  ],
};

export default nextConfig;
