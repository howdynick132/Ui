import { NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { getOrCreateAppConfig } from "@/lib/app-config";
import { ensureUiModelCalibratedIfNeeded, resolveNumCtxForUi } from "@/lib/model-context-calibration";
import { ollamaInferenceFetch } from "@/lib/ollama-inference-concurrency";
import {
  effectiveOllamaBase,
  ensureOllamaModelReadyOrThrow,
  extractOllamaCompletionText,
  ollamaKeepAliveFromAppConfigMinutes,
} from "@/lib/ollama";
import {
  buildCatalogForBatch,
  capBucketSizes,
  depthForRecency,
  filterBucketsByTextEvidence,
  keywordBucketsForBatch,
  parseIndexBucketsJson,
  recencyWhere,
  SMART_SEARCH_BATCH_SIZE,
  SMART_SEARCH_MAX_EXACT_PER_BATCH,
  SMART_SEARCH_MAX_SIMILAR_PER_BATCH,
  smartSearchModelName,
  type ChatBlob,
  type ChatRowForSmartSearch,
} from "@/lib/smart-search-server";
import { SMART_SEARCH_RECENCY } from "@/lib/smart-search-shared";

const bodySchema = z.object({
  query: z.string().min(1).max(800).trim(),
  recency: z.enum(SMART_SEARCH_RECENCY),
  batchIndex: z.number().int().min(0),
});

function refineBuckets(
  query: string,
  blobs: ChatBlob[],
  partial: { exact: string[]; similar: string[] }
): { exact: string[]; similar: string[] } {
  const v = filterBucketsByTextEvidence(query, blobs, partial.exact, partial.similar);
  return capBucketSizes(v.exact, v.similar);
}

/** One Ollama pass for chats `batchIndex * 50 .. +50` in the recency window. */
export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input", details: parsed.error.flatten() }, { status: 400 });
  }

  const { query, recency, batchIndex } = parsed.data;
  const base = effectiveOllamaBase(user);
  const model = smartSearchModelName();
  const appCfg = await getOrCreateAppConfig();
  const ollamaKeepAlive = ollamaKeepAliveFromAppConfigMinutes(appCfg.ollamaModelKeepAliveMinutes);
  try {
    await ensureUiModelCalibratedIfNeeded({
      baseUrl: base,
      modelName: model,
      keepAlive: ollamaKeepAlive,
    });
  } catch {
    /* non-fatal */
  }
  const numCtx = await resolveNumCtxForUi({ appCfg, baseUrl: base, modelName: model });

  try {
    await ensureOllamaModelReadyOrThrow(base, model, { numCtx, keepAlive: ollamaKeepAlive });
  } catch {
    return NextResponse.json({ error: "Could not load model in Ollama" }, { status: 503 });
  }

  const depth = depthForRecency(recency);
  const filter = recencyWhere(recency);

  const allIdRows = await prisma.chat.findMany({
    where: { userId: user.id, projectId: null, ...filter },
    orderBy: { updatedAt: "desc" },
    select: { id: true },
  });
  const allIds = allIdRows.map((r) => r.id);
  const batchCount = allIds.length === 0 ? 0 : Math.ceil(allIds.length / SMART_SEARCH_BATCH_SIZE);

  const start = batchIndex * SMART_SEARCH_BATCH_SIZE;
  const sliceIds = allIds.slice(start, start + SMART_SEARCH_BATCH_SIZE);

  if (sliceIds.length === 0) {
    return NextResponse.json({
      exact: [] as string[],
      similar: [] as string[],
      batchIndex,
      batchCount,
      model,
      fallback: false,
    });
  }

  const rowsUnsorted = await prisma.chat.findMany({
    where: { userId: user.id, projectId: null, id: { in: sliceIds } },
    select: {
      id: true,
      title: true,
      updatedAt: true,
      model: true,
      messages: {
        orderBy: { createdAt: "desc" },
        take: depth.maxMsgs,
        select: { role: true, content: true },
      },
    },
  });

  const rowMap = new Map(rowsUnsorted.map((r) => [r.id, r]));
  const chatRows = sliceIds
    .map((id) => rowMap.get(id))
    .filter((r): r is NonNullable<typeof r> => r !== undefined) as ChatRowForSmartSearch[];

  const { catalog, orderedIds, blobs } = buildCatalogForBatch(chatRows, depth);
  const n = orderedIds.length;

  const system = `You help users find past chat threads from a short description.
You MUST respond with ONLY one JSON object. No markdown, no code fences.

Schema:
{"exact":[1,2,...],"similar":[5,7,...]}

Each number is a chat index from the input (1 through ${n} only).

Rules (be strict — when unsure, omit; omitted chats are unrelated):
- exact: only if the user's specific subject appears in title or excerpts (e.g. a named tech like HTML/React, a concrete deliverable, or a distinctive phrase they used). Generic overlap like "asked the AI", "code", "help", "project", or both being casual assistant chats is NOT enough.
- similar: only if several concrete words or the same narrow topic from the user's description appear in that chat — not because both chats are about "learning" or "writing" in general.
- Prefer empty arrays over padding with loose fits. Fewer, precise results are better than many vague ones.
- At most ${SMART_SEARCH_MAX_EXACT_PER_BATCH} indices in exact and at most ${SMART_SEARCH_MAX_SIMILAR_PER_BATCH} in similar for this batch.
- No duplicate indices; an index cannot appear in both exact and similar (if borderline, use similar only or omit).
- Keep the response short: only integers in two arrays.`;

  const userBlock = `User description:

"""
${query}
"""

Chats (index 1..${n}, title, excerpts):

${catalog}

Return ONLY: {"exact":[...],"similar":[...]} using 1..${n} only.`;

  async function callOllama(think: "low" | undefined): Promise<Response> {
    const body: Record<string, unknown> = {
      model,
      stream: false,
      messages: [
        { role: "system", content: system },
        { role: "user", content: userBlock },
      ],
      options: {
        num_predict: 512,
        temperature: 0.12,
        stop: ["\n\n\n"],
        num_ctx: numCtx,
      },
      keep_alive: ollamaKeepAlive,
    };
    if (think) body.think = think;
    return ollamaInferenceFetch(`${base.replace(/\/$/, "")}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(180_000),
    });
  }

  let res: Response;
  let fallback = false;
  try {
    res = await callOllama("low");
    if (res.status === 400 || res.status === 422) {
      res = await callOllama(undefined);
    }
  } catch {
    const kw = refineBuckets(query, blobs, keywordBucketsForBatch(query, blobs));
    return NextResponse.json({
      exact: kw.exact,
      similar: kw.similar,
      batchIndex,
      batchCount,
      model,
      fallback: true,
    });
  }

  const data = res.ok ? await res.json().catch(() => null) : null;
  const raw = extractOllamaCompletionText(data);
  let partial = parseIndexBucketsJson(raw, orderedIds);

  if (!partial) {
    partial = keywordBucketsForBatch(query, blobs);
    fallback = true;
  }

  const refined = refineBuckets(query, blobs, partial);

  return NextResponse.json({
    exact: refined.exact,
    similar: refined.similar,
    batchIndex,
    batchCount,
    model,
    fallback,
  });
}
