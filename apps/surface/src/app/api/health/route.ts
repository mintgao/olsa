import { unauthorizedResponse, verifyRequestAuth } from "@/lib/auth";
import { createOlsaRuntime } from "@/lib/runtime";
import { getMaskedLLMConfig } from "@/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = verifyRequestAuth(req);
  if (!auth.ok) return unauthorizedResponse();

  const { registry } = createOlsaRuntime();
  const llm = getMaskedLLMConfig();
  const plugins = registry.listStatuses();
  const activeCount = plugins.filter((p) => p.ready).length;

  return Response.json({
    ok: true,
    app: "OLSA",
    codename: "Project Beijing",
    llmConfigured: llm.hasApiKey,
    llmModel: llm.model,
    llmBaseUrl: llm.baseUrl,
    activePluginCount: activeCount,
    totalPluginCount: plugins.length,
    plugins,
  });
}
