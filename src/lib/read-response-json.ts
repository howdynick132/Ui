/**
 * Parse JSON from a fetch Response. Empty or invalid bodies return `fallback`
 * (avoids `Unexpected end of JSON input` when the server returns 500/HTML).
 */
export async function readResponseJson<T extends Record<string, unknown>>(
  r: Response,
  fallback: T
): Promise<T> {
  const text = await r.text();
  if (!text.trim()) return fallback;
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}
