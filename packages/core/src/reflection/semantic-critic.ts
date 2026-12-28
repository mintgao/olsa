import { getPillarById, LOCAL_SERVICE_PILLARS } from "../constitution/pillars";
import { formatAuthStateLabel, type PluginRegistry } from "../registry/plugin-registry";
import type { LLMConfig } from "../schema/config";
import type {
  CapabilitySlot,
  CapabilityUpgradeCard,
  CapabilityUpgradeSuggestion,
  IdealPillarId,
} from "../schema/domain";
import type { ExternalExtensionConfig } from "../schema/external";
import type { TurnTelemetry } from "../schema/telemetry";
import { evaluateCapabilityRadar } from "./capability-radar";

const VALID_SLOTS = new Set<CapabilitySlot>([
  "geo",
  "routing",
  "reviews",
  "commerce.hotel",
  "context",
  "reality",
]);

const VALID_PILLARS = new Set<IdealPillarId>([
  "pillar_1_truth",
  "pillar_2_decision",
  "pillar_3_action",
  "pillar_4_multiturn",
]);

export interface RawSemanticCriticResponse {
  shouldSuggest?: boolean;
  turnReflection?: string;
  suggestions?: Array<{
    gapId?: string;
    slot?: string;
    pillarId?: string;
    gapSummary?: string;
    upgradeBenefit?: string;
    targetPluginId?: string;
    targetPluginName?: string;
    installKind?: string;
    wishlistTitle?: string;
    confidence?: string;
  }>;
}

export type CriticCompleter = (
  llm: LLMConfig,
  systemPrompt: string,
  userPrompt: string
) => Promise<string>;

async function callLLMCriticDefault(
  cfg: LLMConfig,
  systemPrompt: string,
  userPrompt: string
): Promise<string> {
  if (cfg.provider === "anthropic") {
    const baseUrl = (cfg.baseUrl || "https://api.anthropic.com")
      .replace(/\/+$/, "")
      .replace(/\/v1$/, "");
    const res = await fetch(`${baseUrl}/v1/messages`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": cfg.apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: cfg.model || "claude-sonnet-4-5",
        max_tokens: 2200,
        temperature: 0.2,
        system: systemPrompt,
        messages: [{ role: "user", content: userPrompt }],
      }),
      signal: AbortSignal.timeout(25000),
    });
    if (!res.ok) throw new Error(`Critic Anthropic HTTP ${res.status}`);
    const data = (await res.json()) as {
      content?: Array<{ type?: string; text?: string }>;
    };
    return (data.content || [])
      .filter((b) => b.type === "text" && b.text)
      .map((b) => b.text!)
      .join("\n");
  }

  const baseUrl =
    cfg.provider === "gemini" && !cfg.baseUrl.includes("generativelanguage")
      ? "https://generativelanguage.googleapis.com/v1beta/openai"
      : (cfg.baseUrl || "https://api.openai.com/v1").replace(/\/+$/, "");

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${cfg.apiKey}`,
  };
  if (baseUrl.includes("openrouter.ai")) {
    headers["HTTP-Referer"] = "http://localhost:3099";
    headers["X-Title"] = "OLSA Capability Reflection";
  }

  const reqBody: Record<string, unknown> = {
    model:
      cfg.model ||
      (cfg.provider === "gemini" ? "gemini-2.5-flash" : "gpt-4.1-mini"),
    temperature: 0.2,
    max_tokens: 2200,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
  };
  if (baseUrl.includes("openrouter.ai")) {
    reqBody.reasoning = { effort: "low" };
  }

  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers,
    body: JSON.stringify(reqBody),
    signal: AbortSignal.timeout(25000),
  });
  if (!res.ok) throw new Error(`Critic HTTP ${res.status}`);
  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return data.choices?.[0]?.message?.content || "";
}

export function extractJsonObject(raw: string): RawSemanticCriticResponse | null {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1));
    return parsed && typeof parsed === "object"
      ? (parsed as RawSemanticCriticResponse)
      : null;
  } catch {
    return null;
  }
}

export function buildCriticPrompts(params: {
  telemetry: TurnTelemetry;
  registry: PluginRegistry;
  externalExtensions?: ExternalExtensionConfig[];
}): { systemPrompt: string; userPrompt: string } {
  const { telemetry, registry, externalExtensions } = params;
  const allStatuses = registry.listStatuses();

  const activePluginsDesc = allStatuses
    .filter((s) => s.ready)
    .map(
      (s) =>
        `- ${s.manifest.id} (${s.manifest.name}) | runtime=${
          s.manifest.runtime || "server"
        } | slot=${s.manifest.slot} | tier=${
          s.manifest.tier
        } | regions=${s.manifest.regions.join("/")} | auth=${formatAuthStateLabel(
          s.authState
        )}`
    )
    .join("\n");

  const activeExternalDesc = (externalExtensions || [])
    .filter((e) => e.enabled)
    .map(
      (e) =>
        `- ${e.id} (${e.name}) | external_mcp | status=${e.status} | tools=[${e.tools
          .map((t) => t.name)
          .join(", ")}]`
    )
    .join("\n");

  const unconfiguredPluginsDesc = allStatuses
    .filter((s) => !s.ready && s.manifest.tier !== "fallback")
    .map(
      (s) =>
        `- id="${s.manifest.id}" | name="${s.manifest.name}" | runtime=${
          s.manifest.runtime || "server"
        } | slot=${s.manifest.slot} | regions=${s.manifest.regions.join(
          "/"
        )} | signals=[${s.manifest.providesSignals.join(", ")}] | pitch="${
          s.manifest.upgradePitch
        }"`
    )
    .join("\n");

  const tracesDesc =
    telemetry.toolTraces.length > 0
      ? telemetry.toolTraces
          .map(
            (t, i) =>
              `${i + 1}. ${t.toolName}(${t.argsSummary}) [plugin=${t.pluginId || "core"}, ok=${t.ok}]\n   摘要：${t.resultExcerpt}`
          )
          .join("\n")
      : "（本轮未调用外部工具）";

  const pillarsDesc = LOCAL_SERVICE_PILLARS.map(
    (p) => `- ${p.id} (${p.code} ${p.shortLabel}): ${p.summary}`
  ).join("\n");

  const systemPrompt = `你是 OLSA（Open Local Service Agent）的「能力自省复盘器（Capability Critic）」。
你的任务：复盘刚才这一轮真实对话，诊断回答在哪条生服理想态支柱上被「当前缺少的数据源、登录态、实时接口或个人兴趣上下文」拖了后腿。

严格遵守以下原则：
1. **忠于本轮真实痕迹**：仔细看工具返回和最终回答里真正卡壳的地方（例如：OSM 搜空、无法确认最新营业/歇业、缺小红书/大众点评近期实况、酒店只有公开游客价没有登录会员价、官网查不到晚间儿童泳池细则、无法实时查订座余位、缺少用户个人品味收藏）。不要说空洞套话！
2. **克制、宁缺毋滥**：如果本轮只是闲聊，或者现有装备已经把这轮问题答到接近 3 分理想态、没有明显的外部数据/权限瓶颈，必须返回 {"shouldSuggest": false, "turnReflection": "", "suggestions": []}。
3. **优先绑定已安装但未配置的真实插件**：如果白名单里有现成未配置插件能直接解决本轮短板，\`installKind\` 填 \`"builtin_configure"\`，\`targetPluginId\` 必须**一字不差**填白名单里的 \`id\`。
4. **允许诚实提出社区还不存在的新能力（Wishlist）**：如果真正卡死本轮的是目前任何内置插件都解决不了的缺口（例如「大众点评/小红书近期实况评价」「酒店常旅客/OTA 登录态会员价」「餐厅实时订座余位查询」「Tabelog 日本高分榜」），\`installKind\` 填 \`"community_roadmap"\`，\`targetPluginId\` 用 \`"wishlist.<slot>.<short_snake_slug>"\`，\`wishlistTitle\` 填简洁清晰的能力名（8–16字）。
5. **最多输出 2 条最高价值建议**，只保留 \`confidence === "high"\` 且能让下一次同类提问肉眼可见变强的建议。
6. **只输出纯 JSON 对象**，不要包含 Markdown 围栏外的任何解释文字。

生服四大支柱：
${pillarsDesc}`;

  const userPrompt = `【用户本轮提问】
${telemetry.userQuery}

【目标城市与区域判断】
city=${telemetry.targetCity || "未明确"} | region=${telemetry.targetRegion} | archetypes=[${telemetry.archetypes.join(", ")}]

【当前已激活插件】
${activePluginsDesc || "无"}
${activeExternalDesc ? `\n【当前已挂载的外部 MCP 扩展】\n${activeExternalDesc}` : ""}

【可一键配置的未启用插件白名单（只有这里的 id 可用 builtin_configure）】
${unconfiguredPluginsDesc || "无"}

【本轮真实工具调用与返回痕迹】
${tracesDesc}

【Agent 最终给用户的回答节选】
${(telemetry.assistantAnswer || "").slice(0, 1500)}

请返回严格 JSON：
{
  "shouldSuggest": true/false,
  "turnReflection": "一句话点破本轮回答最核心的能力瓶颈（<=42字，大白话）",
  "suggestions": [
    {
      "gapId": "稳定短ID，如 gap.geo.cn_amap 或 wishlist.reviews.cn_local_dianping",
      "slot": "geo | routing | reviews | commerce.hotel | context | reality",
      "pillarId": "pillar_1_truth | pillar_2_decision | pillar_3_action | pillar_4_multiturn",
      "gapSummary": "紧扣本轮刚才真实发生的具体卡点（1句话，<=55字）",
      "upgradeBenefit": "补上这个能力后，下次同类提问具体哪一步会质变（1句话，<=55字）",
      "targetPluginId": "白名单真实id 或 wishlist.<slot>.<slug>",
      "targetPluginName": "插件或能力名",
      "installKind": "builtin_configure | community_roadmap",
      "wishlistTitle": "仅 community_roadmap 时填写简洁能力名",
      "confidence": "high | medium"
    }
  ]
}`;

  return { systemPrompt, userPrompt };
}

/**
 * Validate and ground LLM critic output against real PluginRegistry state,
 * preventing hallucinated plugin IDs or nagging on already-active / dismissed gaps.
 */
export function groundSemanticCriticOutput(params: {
  raw: RawSemanticCriticResponse;
  telemetry: TurnTelemetry;
  registry: PluginRegistry;
  dismissedGapIds?: string[];
}): CapabilityUpgradeCard | null {
  const { raw, telemetry, registry } = params;
  if (!raw.shouldSuggest || !Array.isArray(raw.suggestions)) {
    return null;
  }

  const dismissed = new Set(params.dismissedGapIds || []);
  const unconfiguredMap = new Map(
    registry
      .listStatuses()
      .filter((s) => !s.ready && s.manifest.tier !== "fallback")
      .map((s) => [s.manifest.id, s])
  );

  const suggestions: CapabilityUpgradeSuggestion[] = [];
  const seenTargets = new Set<string>();

  for (const item of raw.suggestions) {
    if (suggestions.length >= 2) break;
    if (item.confidence === "medium" && suggestions.length >= 1) continue;

    const gapSummary = (item.gapSummary || "").trim();
    const upgradeBenefit = (item.upgradeBenefit || "").trim();
    if (!gapSummary || !upgradeBenefit) continue;

    const slot: CapabilitySlot = VALID_SLOTS.has(item.slot as CapabilitySlot)
      ? (item.slot as CapabilitySlot)
      : "reviews";
    const pillarId: IdealPillarId = VALID_PILLARS.has(item.pillarId as IdealPillarId)
      ? (item.pillarId as IdealPillarId)
      : "pillar_1_truth";
    const pillar = getPillarById(pillarId);

    const rawPluginId = (item.targetPluginId || "").trim();
    const matchedBuiltin = unconfiguredMap.get(rawPluginId);

    let installKind: "builtin_configure" | "community_roadmap";
    let targetPluginId: string;
    let targetPluginName: string;
    let wishlistTitle: string | undefined;

    if (matchedBuiltin) {
      installKind = "builtin_configure";
      targetPluginId = matchedBuiltin.manifest.id;
      targetPluginName = matchedBuiltin.manifest.name;
    } else {
      // If critic cited an already-active plugin, skip it (never suggest what's already active!)
      if (rawPluginId && registry.isPluginActive(rawPluginId)) {
        continue;
      }
      installKind = "community_roadmap";
      const safeSlug = (rawPluginId || `wishlist.${slot}.custom`)
        .toLowerCase()
        .replace(/[^a-z0-9._-]+/g, "_")
        .slice(0, 64);
      targetPluginId = safeSlug.startsWith("wishlist.") || safeSlug.startsWith("community.")
        ? safeSlug
        : `wishlist.${slot}.${safeSlug}`;
      targetPluginName = (item.targetPluginName || item.wishlistTitle || "社区扩展能力").trim();
      wishlistTitle = (item.wishlistTitle || targetPluginName).trim();
    }

    const gapId = (
      item.gapId?.trim() ||
      (installKind === "builtin_configure" ? `gap.${targetPluginId}` : targetPluginId)
    )
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, "_")
      .slice(0, 72);

    if (dismissed.has(gapId) || seenTargets.has(targetPluginId)) continue;
    seenTargets.add(targetPluginId);

    suggestions.push({
      gapId,
      slot,
      pillarId,
      pillarLabel: `${pillar.code} · ${pillar.shortLabel}`,
      gapSummary,
      upgradeBenefit,
      targetPluginId,
      targetPluginName,
      installKind,
      canRerunInPlace: installKind === "builtin_configure",
      wishlistTitle,
    });
  }

  if (suggestions.length === 0) return null;

  return {
    cardType: "capability_upgrade",
    id: `radar_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    region: telemetry.targetRegion,
    mode: "hybrid_semantic",
    turnReflection: raw.turnReflection?.trim() || undefined,
    suggestions,
  };
}

/**
 * Hybrid Capability Reflection Engine:
 * 1) Runs post-turn semantic reflection with full turn telemetry, tool traces, and final prose.
 * 2) Grounds suggestions against real PluginRegistry state + supports community wishlist discovery.
 * 3) Gracefully falls back to deterministic rules if the LLM call fails or returns invalid JSON.
 */
export async function runHybridCapabilityReflection(params: {
  llm: LLMConfig;
  telemetry: TurnTelemetry;
  registry: PluginRegistry;
  externalExtensions?: ExternalExtensionConfig[];
  dismissedGapIds?: string[];
  completer?: CriticCompleter;
}): Promise<CapabilityUpgradeCard | null> {
  const { llm, telemetry, registry, externalExtensions, dismissedGapIds } = params;

  // Skip reflection on trivial chitchat turns with zero tool activity & very short answer
  const hadDomainActivity =
    telemetry.invocations.length > 0 ||
    telemetry.toolTraces.length > 0 ||
    telemetry.archetypes.length > 0;
  if (!hadDomainActivity && (telemetry.assistantAnswer?.length || 0) < 120) {
    return null;
  }

  try {
    const { systemPrompt, userPrompt } = buildCriticPrompts({
      telemetry,
      registry,
      externalExtensions,
    });
    const complete = params.completer || callLLMCriticDefault;
    const rawText = await complete(llm, systemPrompt, userPrompt);
    const parsed = extractJsonObject(rawText);
    if (parsed) {
      return groundSemanticCriticOutput({
        raw: parsed,
        telemetry,
        registry,
        dismissedGapIds,
      });
    }
  } catch {
    // Graceful fallback to deterministic rule engine below
  }

  return evaluateCapabilityRadar({ telemetry, registry, dismissedGapIds });
}
