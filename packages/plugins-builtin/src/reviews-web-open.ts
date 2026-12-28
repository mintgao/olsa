import type { ReviewSnippet, ReviewsPlugin } from "@olsa/core";
import { USER_AGENT, decodeHtmlEntities, stripDdgRedirect } from "./shared/geo-utils";

async function searchDuckDuckGoHtml(query: string): Promise<ReviewSnippet[]> {
  try {
    const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
    const res = await fetch(url, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml",
        "Accept-Language": "en-US,en;q=0.9,zh-CN;q=0.8",
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return [];
    const html = await res.text();
    const results: ReviewSnippet[] = [];

    const blocks = html.split(/class="result results_links/i).slice(1, 9);
    for (const block of blocks) {
      const titleMatch = block.match(
        /class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i
      );
      if (!titleMatch) continue;
      const snippetMatch = block.match(
        /class="result__snippet"[^>]*>([\s\S]*?)<\/a>|class="result__snippet"[^>]*>([\s\S]*?)<\/div>/i
      );
      const rawUrl = stripDdgRedirect(decodeHtmlEntities(titleMatch[1]));
      const title = decodeHtmlEntities(titleMatch[2]);
      const snippet = decodeHtmlEntities(snippetMatch?.[1] || snippetMatch?.[2] || "");
      if (title && rawUrl.startsWith("http")) {
        results.push({
          source: "duckduckgo",
          title,
          snippet: snippet.slice(0, 240),
          url: rawUrl,
        });
      }
      if (results.length >= 6) break;
    }
    return results;
  } catch {
    return [];
  }
}

async function searchWikivoyage(topic: string, city: string): Promise<ReviewSnippet[]> {
  try {
    const params = new URLSearchParams({
      action: "query",
      list: "search",
      srsearch: `${city} ${topic}`,
      srlimit: "2",
      format: "json",
    });
    const res = await fetch(`https://en.wikivoyage.org/w/api.php?${params.toString()}`, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      query?: { search?: Array<{ title: string; snippet: string }> };
    };
    return (data.query?.search || []).map((item) => ({
      source: "wikivoyage",
      title: `Wikivoyage: ${item.title}`,
      snippet: decodeHtmlEntities(item.snippet).slice(0, 220),
      url: `https://en.wikivoyage.org/wiki/${encodeURIComponent(item.title.replace(/\s+/g, "_"))}`,
    }));
  } catch {
    return [];
  }
}

export const reviewsWebOpenPlugin: ReviewsPlugin = {
  manifest: {
    id: "olsa.reviews.web-open",
    name: "公开网页 / Reddit / Wikivoyage 口碑（兜底）",
    shortName: "公开网页口碑",
    version: "0.1.0",
    slot: "reviews",
    tier: "fallback",
    regions: ["GLOBAL", "CN", "JP", "US", "EU"],
    authMode: "zero_key",
    priority: 10,
    providesSignals: ["basic_public_mentions"],
    description: "免 Key 抓取公开讨论与旅行指南片段，作为无商业搜索 Key 时的兜底口碑源。",
    upgradePitch: "默认免 Key 可用。",
    defaultEnabled: true,
  },

  isReady() {
    return true;
  },

  getAuthState() {
    return "zero_key";
  },

  async mineReviews(input) {
    const [ddgResults, wikiResults] = await Promise.all([
      searchDuckDuckGoHtml(`${input.placeOrTopic} ${input.city} reddit review`),
      searchWikivoyage(input.placeOrTopic, input.city),
    ]);
    const snippets = [...ddgResults, ...wikiResults].slice(0, 7);

    return {
      snippets,
      summaryText:
        snippets.length > 0
          ? snippets
              .map((s, i) => `[${i + 1}|${s.source}] ${s.title}\n${s.snippet}\n${s.url}`)
              .join("\n\n")
          : `暂未抓到 "${input.placeOrTopic}" 的公开社区评论片段，请明确标注为待实测。`,
      signals: snippets.length > 0 ? ["basic_public_mentions"] : [],
      evidenceLevel: "community_signal",
    };
  },
};
