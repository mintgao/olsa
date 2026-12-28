import type { RealityPlugin } from "@olsa/core";
import { USER_AGENT, mapWeatherCode } from "./shared/geo-utils";

export const realityLivePlugin: RealityPlugin = {
  manifest: {
    id: "olsa.reality.open-meteo",
    name: "实时天气日落与官网 JSON-LD 核验",
    shortName: "实时实况核验",
    version: "0.1.0",
    slot: "reality",
    tier: "fallback",
    regions: ["GLOBAL", "CN", "JP", "US", "EU"],
    authMode: "zero_key",
    priority: 20,
    providesSignals: ["live_weather", "sunset_time", "official_jsonld"],
    description: "实时拉取城市气温、降雨与日落时间，并解析商家官网公开 JSON-LD 营业与预订字段。",
    upgradePitch: "默认免 Key 已启用，帮助规避天气、日落和闭馆踩坑。",
    defaultEnabled: true,
  },

  isReady() {
    return true;
  },

  getAuthState() {
    return "zero_key";
  },

  async checkReality(input, _ctx, geocodeFn) {
    const parts: string[] = [];
    const signals: string[] = [];

    const geo = await geocodeFn(input.city);
    if (geo) {
      try {
        const res = await fetch(
          `https://api.open-meteo.com/v1/forecast?latitude=${geo.lat.toFixed(
            4
          )}&longitude=${geo.lng.toFixed(
            4
          )}&current=temperature_2m,precipitation,weather_code&daily=sunrise,sunset&timezone=auto&forecast_days=1`,
          { signal: AbortSignal.timeout(6000) }
        );
        if (res.ok) {
          const d = (await res.json()) as {
            current?: { temperature_2m?: number; precipitation?: number; weather_code?: number };
            daily?: { sunrise?: string[]; sunset?: string[] };
          };
          const mapped = mapWeatherCode(d.current?.weather_code ?? 0);
          parts.push(
            `当前天气（${geo.label}）：${mapped.condition}，${Math.round(
              d.current?.temperature_2m ?? 0
            )}°C，降水 ${d.current?.precipitation ?? 0}mm；日落约 ${(
              d.daily?.sunset?.[0] || ""
            ).slice(11, 16)}`
          );
          signals.push("live_weather", "sunset_time");
        }
      } catch {
        // ignore
      }
    }

    if (input.url && input.url.startsWith("https://")) {
      try {
        const res = await fetch(input.url, {
          headers: { "User-Agent": USER_AGENT, Accept: "text/html" },
          signal: AbortSignal.timeout(7000),
        });
        if (res.ok) {
          const html = await res.text();
          const ldMatches = [
            ...html.matchAll(
              /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi
            ),
          ];
          for (const m of ldMatches.slice(0, 3)) {
            try {
              const obj = JSON.parse(m[1]) as Record<string, unknown>;
              const interesting: Record<string, unknown> = {};
              for (const k of [
                "name",
                "openingHours",
                "priceRange",
                "telephone",
                "servesCuisine",
                "acceptsReservations",
              ]) {
                if (obj[k] !== undefined) interesting[k] = obj[k];
              }
              if (Object.keys(interesting).length > 0) {
                parts.push(`官网 JSON-LD 核验 (${input.url}): ${JSON.stringify(interesting)}`);
                signals.push("official_jsonld");
              }
            } catch {
              // ignore bad json-ld
            }
          }
        }
      } catch {
        parts.push(`官网 ${input.url} 实时抓取失败，请提醒用户行前复核。`);
      }
    }

    return {
      summaryText: parts.join("\n") || "暂未获取到实时天气或官网结构化数据。",
      signals,
      evidenceLevel: "live_api",
    };
  },
};
