import type { ReviewSnippet, ReviewsPlugin } from "@olsa/core";

export const reviewsTavilyPlugin: ReviewsPlugin = {
  manifest: {
    id: "olsa.reviews.tavily",
    name: "Tavily 深度口碑检索",
    shortName: "Tavily 深度",
    version: "0.1.0",
    slot: "reviews",
    tier: "enhanced",
    regions: ["GLOBAL", "CN", "JP", "US", "EU"],
    authMode: "api_key",
    priority: 55,
    providesSignals: ["balanced_local_reviews", "wait_time_warnings", "signature_dishes"],
    description: "专为 AI Agent 优化的深度网页搜索，精准抓取 Reddit、本地美食博客与近期真实踩坑记录。",
    upgradePitch: "接入 Tavily Key 后，不论使用哪家大模型，都能稳定拉取近几个月正反两面口碑与排队避雷信息。",
    setupGuideUrl: "https://app.tavily.com/",
    configFields: [
      {
        key: "apiKey",
        label: "Tavily API Key",
        type: "secret",
        required: true,
        placeholder: "tvly-...",
        helpText: "每月提供免费个人额度，优先用于口碑与避雷信号检索。",
      },
    ],
    defaultEnabled: true,
  },

  isReady(ctx) {
    return Boolean(ctx.settings.apiKey?.trim());
  },

  getAuthState(ctx) {
    return ctx.settings.apiKey?.trim() ? "api_authenticated" : "unconfigured";
  },

  async mineReviews(input, ctx) {
    const apiKey = ctx.settings.apiKey?.trim();
    if (!apiKey) {
      return {
        snippets: [],
        summaryText: "未配置 Tavily API Key。",
        signals: [],
        evidenceLevel: "community_signal",
      };
    }

    const focusText = input.focus || "worth it tourist trap wait time reddit";
    const query = `${input.placeOrTopic} ${input.city} ${focusText}`;

    const res = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: apiKey,
        query,
        search_depth: "advanced",
        max_results: 6,
      }),
      signal: AbortSignal.timeout(9000),
    });

    if (!res.ok) {
      return {
        snippets: [],
        summaryText: `Tavily 检索返回状态 ${res.status}。`,
        signals: [],
        evidenceLevel: "community_signal",
      };
    }

    const data = (await res.json()) as {
      results?: Array<{ title?: string; content?: string; url?: string }>;
    };

    const snippets: ReviewSnippet[] = (data.results || [])
      .filter((r) => r.title && r.url)
      .map((r) => ({
        source: "tavily",
        title: r.title!.trim(),
        snippet: (r.content || "").slice(0, 260).trim(),
        url: r.url!,
      }));

    return {
      snippets,
      summaryText:
        snippets.length > 0
          ? snippets
              .map((s, i) => `[${i + 1}] ${s.title}\n${s.snippet}\n${s.url}`)
              .join("\n\n")
          : "Tavily 暂未返回匹配讨论。",
      signals: ["balanced_local_reviews", "wait_time_warnings", "signature_dishes"],
      evidenceLevel: "community_signal",
    };
  },
};
