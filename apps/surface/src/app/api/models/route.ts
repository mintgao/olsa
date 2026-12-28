import type { LLMProvider } from "@olsa/core";
import { unauthorizedResponse, verifyRequestAuth } from "@/lib/auth";
import { fetchProviderModels } from "@/lib/model-catalog";
import { readWorkspaceConfig } from "@/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const auth = verifyRequestAuth(req);
  if (!auth.ok) return unauthorizedResponse();

  const body = (await req.json().catch(() => ({}))) as {
    provider?: LLMProvider;
    baseUrl?: string;
    apiKey?: string;
  };

  const saved = readWorkspaceConfig();
  const provider = body.provider || saved.llm.provider;
  const baseUrl = (body.baseUrl ?? saved.llm.baseUrl).trim();
  const apiKey = body.apiKey?.trim() || saved.llm.apiKey || undefined;

  try {
    const { models, recommendedId } = await fetchProviderModels({
      provider,
      baseUrl,
      apiKey,
    });
    return Response.json({ ok: true, models, recommendedId });
  } catch (err) {
    return Response.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "模型列表拉取失败",
        models: [],
      },
      { status: 502 }
    );
  }
}
