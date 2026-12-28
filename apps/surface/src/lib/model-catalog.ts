import type { LLMProvider } from "@olsa/core";

export interface LiveModelOption {
  id: string;
  name: string;
  created?: number;
  contextLength?: number;
  featured?: boolean;
}

interface RawModelEntry {
  id?: string;
  name?: string;
  created?: number;
  context_length?: number;
  architecture?: { output_modalities?: string[] };
  supported_parameters?: string[];
}

const EXCLUDE_ID_RE =
  /(embed|moderation|whisper|tts|dall-e|imagen|banana|transcribe|audio|realtime)/i;
const FEATURED_ID_RE =
  /^(anthropic\/claude-|openai\/gpt-|google\/gemini-|deepseek\/deepseek-|x-ai\/grok-|qwen\/qwen)/i;
const FEATURED_DIRECT_RE = /^(claude-|gpt-|gemini-|deepseek-)/i;

function resolveModelsEndpoint(provider: LLMProvider, baseUrl: string): string {
  const clean = (baseUrl || "").trim().replace(/\/+$/, "");
  if (provider === "anthropic") {
    const root = (clean || "https://api.anthropic.com").replace(/\/v1$/, "");
    return `${root}/v1/models`;
  }
  if (provider === "gemini" && !clean.includes("generativelanguage")) {
    return "https://generativelanguage.googleapis.com/v1beta/openai/models";
  }
  return `${clean || "https://api.openai.com/v1"}/models`;
}

export async function fetchProviderModels(params: {
  provider: LLMProvider;
  baseUrl: string;
  apiKey?: string;
}): Promise<{ models: LiveModelOption[]; recommendedId: string }> {
  const endpoint = resolveModelsEndpoint(params.provider, params.baseUrl);
  const headers: Record<string, string> = { Accept: "application/json" };

  if (params.provider === "anthropic") {
    if (params.apiKey) headers["x-api-key"] = params.apiKey;
    headers["anthropic-version"] = "2023-06-01";
  } else if (params.apiKey) {
    headers["Authorization"] = `Bearer ${params.apiKey}`;
  }

  const res = await fetch(endpoint, {
    method: "GET",
    headers,
    signal: AbortSignal.timeout(8000),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`拉取模型列表失败 (${res.status}): ${errText.slice(0, 140)}`);
  }

  const payload = (await res.json()) as {
    data?: RawModelEntry[];
    models?: RawModelEntry[];
  };
  const rawList = Array.isArray(payload.data)
    ? payload.data
    : Array.isArray(payload.models)
    ? payload.models
    : [];

  const seen = new Set<string>();
  const models: LiveModelOption[] = [];

  for (const m of rawList) {
    const id = (m.id || "").trim();
    if (!id || seen.has(id) || id.endsWith(":batch") || EXCLUDE_ID_RE.test(id)) continue;
    if (
      Array.isArray(m.architecture?.output_modalities) &&
      !m.architecture!.output_modalities.includes("text")
    ) {
      continue;
    }
    if (
      Array.isArray(m.supported_parameters) &&
      !m.supported_parameters.includes("tools")
    ) {
      continue;
    }

    seen.add(id);
    const featured = FEATURED_ID_RE.test(id) || FEATURED_DIRECT_RE.test(id);
    models.push({
      id,
      name: (m.name || id).trim(),
      created: typeof m.created === "number" ? m.created : undefined,
      contextLength: typeof m.context_length === "number" ? m.context_length : undefined,
      featured,
    });
  }

  models.sort((a, b) => {
    if (Boolean(a.featured) !== Boolean(b.featured)) return a.featured ? -1 : 1;
    const ca = a.created ?? 0;
    const cb = b.created ?? 0;
    if (ca !== cb) return cb - ca;
    return a.id.localeCompare(b.id);
  });

  const sonnet = models.find(
    (m) =>
      /^(anthropic\/claude-sonnet|claude-sonnet)/i.test(m.id) &&
      !/(free|batch|preview|thinking)/i.test(m.id)
  );
  const recommendedId =
    sonnet?.id || models.find((m) => m.featured)?.id || models[0]?.id || "";

  return { models, recommendedId };
}
