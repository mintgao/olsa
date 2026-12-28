import type { ReviewSnippet, ReviewsPlugin } from "@olsa/core";

export const reviewsOpenRouterPlugin: ReviewsPlugin = {
  manifest: {
    id: "olsa.reviews.openrouter-web",
    name: "OpenRouter Exa 全网深度口碑",
    shortName: "OpenRouter 全网",
    version: "0.1.0",
    slot: "reviews",
    tier: "enhanced",
    regions: ["GLOBAL", "CN", "JP", "US", "EU"],
    authMode: "llm_derived",
    priority: 40,
    providesSignals: ["balanced_local_reviews", "wait_time_warnings", "signature_dishes"],
    description: "自动复用你已配置的 OpenRouter 密钥调用 Exa 全网实时搜索，提纯正反评价、排队与避雷线索。",
    upgradePitch: "当模型配置为 OpenRouter 时自动激活，无需额外购买搜索 API 即可获得全网正反口碑与出处。",
    defaultEnabled: true,
  },

  isReady(ctx) {
    return Boolean(ctx.llm.apiKey && ctx.llm.baseUrl.includes("openrouter.ai"));
  },

  getAuthState(ctx) {
    return this.isReady(ctx) ? "api_authenticated" : "unconfigured";
  },

  async mineReviews(input, ctx) {
    const apiKey = ctx.llm.apiKey;
    if (!apiKey || !ctx.llm.baseUrl.includes("openrouter.ai")) {
      return {
        snippets: [],
        summaryText: "当前模型未使用 OpenRouter。",
        signals: [],
        evidenceLevel: "community_signal",
        degradedReason: "not_openrouter",
      };
    }

    const isChinese = /[\u4e00-\u9fa5]/.test(`${input.city}${input.placeOrTopic}`);
    const focusText =
      input.focus ||
      (isChinese
        ? "真实评价 招牌 避雷 排队 人均"
        : "reddit reviews signature dishes wait time tourist trap");

    const prompt = isChinese
      ? `请基于实时全网搜索结果，整理关于「${input.city} ${input.placeOrTopic}」的真实顾客口碑（重点关注：${focusText}）。\n` +
        `请简洁列出：具体店名、地址/位置线索（若原文有）、评分或样本量（若原文有）、真实好评招牌项、明确吐槽/避雷点与时间线索。不要编造任何搜索结果里没有的信息。`
      : `Based on live web search results, extract genuine local/traveler reviews for "${input.placeOrTopic}" in ${input.city} (focus: ${focusText}). ` +
        `Prioritize Reddit threads, local food media, and recent reviews; call out tourist traps, wait times, signature orders, and concrete flaws. Do not fabricate anything absent from search results.`;

    const callOnce = async (modelId: string) => {
      const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
          "HTTP-Referer": "http://localhost:3099",
          "X-Title": "OLSA (Project Beijing)",
        },
        body: JSON.stringify({
          model: modelId,
          plugins: [{ id: "web", max_results: 5 }],
          max_tokens: 1800,
          reasoning: { effort: "low" },
          messages: [{ role: "user", content: prompt }],
        }),
        signal: AbortSignal.timeout(22000),
      });
      if (!res.ok) return null;
      return (await res.json()) as {
        choices?: Array<{
          message?: {
            content?: string;
            annotations?: Array<{
              type?: string;
              url_citation?: {
                url?: string;
                title?: string;
                content?: string;
              };
            }>;
          };
        }>;
      };
    };

    const primaryModel = ctx.llm.model || "openai/gpt-4.1-mini";
    let data = await callOnce(primaryModel);
    if (!data && primaryModel !== "openai/gpt-4.1-mini") {
      data = await callOnce("openai/gpt-4.1-mini");
    }

    const msg = data?.choices?.[0]?.message;
    if (!msg) {
      return {
        snippets: [],
        summaryText: "OpenRouter 全网检索暂时未返回结果。",
        signals: [],
        evidenceLevel: "community_signal",
      };
    }

    const digest = (msg.content || "").trim();
    const seenUrls = new Set<string>();
    const snippets: ReviewSnippet[] = [];

    for (const ann of msg.annotations || []) {
      const cit = ann.url_citation;
      if (!cit?.url || seenUrls.has(cit.url)) continue;
      seenUrls.add(cit.url);
      snippets.push({
        source: "openrouter_web",
        title: (cit.title || cit.url).trim(),
        snippet: (cit.content || "").replace(/\s+/g, " ").trim().slice(0, 280),
        url: cit.url,
      });
    }

    const sourcesBlock = snippets
      .map((s, i) => `[${i + 1}] ${s.title}\n${s.url}\n摘录: ${s.snippet}`)
      .join("\n\n");

    const summaryText = [
      "=== OpenRouter Exa 全网实时口碑提纯 ===",
      digest,
      sourcesBlock ? `\n=== 原始来源引用 (${snippets.length} 条) ===\n${sourcesBlock}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    return {
      snippets:
        snippets.length > 0
          ? snippets
          : digest
          ? [{ source: "openrouter_web", title: "OpenRouter 综合提纯", snippet: digest.slice(0, 260), url: "https://openrouter.ai" }]
          : [],
      summaryText,
      signals: ["balanced_local_reviews", "wait_time_warnings", "signature_dishes"],
      evidenceLevel: "community_signal",
    };
  },
};
