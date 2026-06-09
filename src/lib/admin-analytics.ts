/**
 * Admin usage analytics: aggregate assistant messages into summaries, series, and breakdowns.
 * Token counts prefer Ollama stream stats in responseMeta; otherwise a rough estimate from content length.
 */

export type AnalyticsRange = "7d" | "30d" | "90d" | "365d";

export type RawAssistantRow = {
  id: string;
  createdAt: Date;
  content: string;
  responseMeta: string | null;
  chat: {
    model: string;
    id: string;
    userId: string;
    user: { displayName: string | null; email: string };
  };
};

export type DayBucket = {
  /** ISO date yyyy-mm-dd (UTC) */
  key: string;
  /** Short label for axis */
  label: string;
  messages: number;
  tokens: number;
  /** Per-model splits for tooltips */
  byModel: Record<string, { messages: number; tokens: number }>;
};

export type ModelRow = {
  rank: number;
  model: string;
  messages: number;
  tokens: number;
  pctMessages: number;
};

export type UserRow = {
  rank: number;
  userId: string;
  label: string;
  initials: string;
  messages: number;
  tokens: number;
};

export type AnalyticsPayload = {
  range: AnalyticsRange;
  rangeStart: string;
  rangeEnd: string;
  summary: {
    assistantMessages: number;
    tokens: number;
    chats: number;
    users: number;
  };
  /** Calendar days in order (UTC), including zeros */
  daily: DayBucket[];
  byModel: ModelRow[];
  byUser: UserRow[];
};

const MS_DAY = 86_400_000;

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function parseMeta(raw: string | null): Record<string, unknown> | null {
  if (!raw?.trim()) return null;
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function estimateTokensFromRow(row: RawAssistantRow): number {
  const meta = parseMeta(row.responseMeta);
  const len = row.content?.length ?? 0;
  if (!meta) return Math.max(1, Math.round(len / 4));
  const ec = num(meta.evalCount) ?? num(meta.eval_count);
  const pec = num(meta.promptEvalCount) ?? num(meta.prompt_eval_count);
  if (ec != null || pec != null) return Math.max(0, (pec ?? 0) + (ec ?? 0));
  return Math.max(1, Math.round(len / 4));
}

export function modelLabelForRow(row: RawAssistantRow): string {
  const meta = parseMeta(row.responseMeta);
  const m =
    meta && typeof meta.model === "string" && meta.model.trim()
      ? meta.model.trim()
      : row.chat.model?.trim();
  return m || "unknown";
}

export function rangeToStartMs(range: AnalyticsRange): number {
  const now = Date.now();
  switch (range) {
    case "7d":
      return now - 7 * MS_DAY;
    case "30d":
      return now - 30 * MS_DAY;
    case "90d":
      return now - 90 * MS_DAY;
    case "365d":
    default:
      return now - 365 * MS_DAY;
  }
}

function utcDayKey(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function dayKeyToLabel(key: string): string {
  const [y, mo, da] = key.split("-").map(Number);
  if (!y || !mo || !da) return key;
  const d = new Date(Date.UTC(y, mo - 1, da));
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function enumerateDayKeys(startMs: number, endMs: number): string[] {
  const start = new Date(startMs);
  const end = new Date(endMs);
  const startDay = Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate());
  const endDay = Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate());
  const keys: string[] = [];
  for (let t = startDay; t <= endDay; t += MS_DAY) {
    keys.push(utcDayKey(new Date(t)));
  }
  return keys;
}

function userDisplayLabel(user: { displayName: string | null; email: string }): string {
  const n = user.displayName?.trim();
  if (n) return n;
  return user.email?.trim() || "User";
}

function initialsFromLabel(label: string): string {
  const parts = label.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0]![0]! + parts[1]![0]!).toUpperCase();
  }
  const s = parts[0] ?? "?";
  return s.slice(0, 2).toUpperCase();
}

export function buildAnalyticsPayload(
  rows: RawAssistantRow[],
  range: AnalyticsRange
): AnalyticsPayload {
  const endMs = Date.now();
  const startMs = rangeToStartMs(range);
  const rangeEndIso = new Date(endMs).toISOString();

  const chatIds = new Set<string>();
  const userIds = new Set<string>();
  let totalTokens = 0;

  const modelAgg = new Map<string, { messages: number; tokens: number }>();
  const userAgg = new Map<
    string,
    { label: string; messages: number; tokens: number }
  >();

  const dayMap = new Map<string, DayBucket>();

  for (const key of enumerateDayKeys(startMs, endMs)) {
    dayMap.set(key, {
      key,
      label: dayKeyToLabel(key),
      messages: 0,
      tokens: 0,
      byModel: {},
    });
  }

  let totalMessages = 0;
  for (const row of rows) {
    const t = row.createdAt.getTime();
    if (t < startMs || t > endMs) continue;
    totalMessages += 1;

    const model = modelLabelForRow(row);
    const tokens = estimateTokensFromRow(row);
    totalTokens += tokens;

    chatIds.add(row.chat.id);
    userIds.add(row.chat.userId);

    const ma = modelAgg.get(model) ?? { messages: 0, tokens: 0 };
    ma.messages += 1;
    ma.tokens += tokens;
    modelAgg.set(model, ma);

    const ul = userDisplayLabel(row.chat.user);
    const ua = userAgg.get(row.chat.userId) ?? { label: ul, messages: 0, tokens: 0 };
    ua.messages += 1;
    ua.tokens += tokens;
    ua.label = ul;
    userAgg.set(row.chat.userId, ua);

    const dk = utcDayKey(row.createdAt);
    let bucket = dayMap.get(dk);
    if (!bucket) {
      bucket = {
        key: dk,
        label: dayKeyToLabel(dk),
        messages: 0,
        tokens: 0,
        byModel: {},
      };
      dayMap.set(dk, bucket);
    }
    bucket.messages += 1;
    bucket.tokens += tokens;
    const bm = bucket.byModel[model] ?? { messages: 0, tokens: 0 };
    bm.messages += 1;
    bm.tokens += tokens;
    bucket.byModel[model] = bm;
  }

  const daily = [...dayMap.values()].sort((a, b) => a.key.localeCompare(b.key));

  const modelList = [...modelAgg.entries()]
    .map(([model, v]) => ({ model, ...v }))
    .sort((a, b) => b.tokens - a.tokens);

  const byModel: ModelRow[] = modelList.map((m, i) => ({
    rank: i + 1,
    model: m.model,
    messages: m.messages,
    tokens: m.tokens,
    pctMessages: totalMessages > 0 ? (m.messages / totalMessages) * 100 : 0,
  }));

  const userList = [...userAgg.entries()]
    .map(([userId, v]) => ({ userId, ...v }))
    .sort((a, b) => b.tokens - a.tokens);

  const byUser: UserRow[] = userList.map((u, i) => ({
    rank: i + 1,
    userId: u.userId,
    label: u.label,
    initials: initialsFromLabel(u.label),
    messages: u.messages,
    tokens: u.tokens,
  }));

  return {
    range,
    rangeStart: new Date(startMs).toISOString(),
    rangeEnd: rangeEndIso,
    summary: {
      assistantMessages: totalMessages,
      tokens: totalTokens,
      chats: chatIds.size,
      users: userIds.size,
    },
    daily,
    byModel,
    byUser,
  };
}

export function formatTokenCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(Math.round(n));
}
