import type { LLMConfig } from "@olsa/core";
import { unauthorizedResponse, verifyRequestAuth } from "@/lib/auth";
import { getMaskedLLMConfig, writeLLMConfig } from "@/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = verifyRequestAuth(req);
  if (!auth.ok) return unauthorizedResponse();
  return Response.json({ llm: getMaskedLLMConfig() });
}

export async function POST(req: Request) {
  const auth = verifyRequestAuth(req);
  if (!auth.ok) return unauthorizedResponse();

  const body = (await req.json().catch(() => ({}))) as {
    llm?: Partial<LLMConfig>;
  };

  if (!body.llm) {
    return Response.json({ error: "缺少 llm 配置对象" }, { status: 400 });
  }

  writeLLMConfig(body.llm);
  return Response.json({ ok: true, llm: getMaskedLLMConfig() });
}
