import type { CanonicalPlace, GeoPlugin, PlaceMediaItem } from "@olsa/core";
import {
  buildAppleMapsUrl,
  buildGoogleMapsUrl,
  categoryLabel,
  gcj02ToWgs84,
  haversineMeters,
  makeId,
} from "./shared/geo-utils";

interface RawAmapPoi {
  id?: string;
  name?: string;
  type?: string;
  address?: string | string[];
  location?: string;
  tel?: string | string[];
  business_area?: string | string[];
  adname?: string | string[];
  cityname?: string | string[];
  distance?: string;
  biz_ext?: {
    rating?: string | string[];
    cost?: string | string[];
    opentime2?: string | string[];
  };
  photos?: Array<{
    title?: string | string[];
    url?: string;
  }>;
  tag?: string | string[];
}

function parseAmapPoi(
  p: RawAmapPoi,
  index: number,
  fallbackCategory?: string,
  anchor?: { lat: number; lng: number; label: string }
): CanonicalPlace | null {
  if (!p.name || !p.location) return null;
  const [lngStr, latStr] = p.location.split(",");
  const gcjLng = parseFloat(lngStr);
  const gcjLat = parseFloat(latStr);
  if (!Number.isFinite(gcjLng) || !Number.isFinite(gcjLat)) return null;
  const wgs = gcj02ToWgs84(gcjLng, gcjLat);

  const ratingNum = parseFloat(
    typeof p.biz_ext?.rating === "string" ? p.biz_ext.rating : ""
  );
  const costNum = parseFloat(
    typeof p.biz_ext?.cost === "string" ? p.biz_ext.cost : ""
  );
  const priceLevel =
    Number.isFinite(costNum) && costNum > 0
      ? `¥${Math.round(costNum)}/人`
      : undefined;
  const address =
    typeof p.address === "string" && p.address.trim() ? p.address.trim() : undefined;
  const phone = typeof p.tel === "string" && p.tel.trim() ? p.tel.trim() : undefined;
  const adname = typeof p.adname === "string" && p.adname.trim() ? p.adname.trim() : undefined;
  const cityname =
    typeof p.cityname === "string" && p.cityname.trim() ? p.cityname.trim() : undefined;
  const openingHours =
    typeof p.biz_ext?.opentime2 === "string" && p.biz_ext.opentime2.trim()
      ? p.biz_ext.opentime2.trim()
      : undefined;
  const area =
    (typeof p.business_area === "string" && p.business_area.trim()) ||
    adname ||
    anchor?.label ||
    cityname;
  const shortType =
    typeof p.type === "string" && p.type
      ? p.type.split(";").pop() || p.type
      : categoryLabel(fallbackCategory);
  const distNum = p.distance
    ? parseFloat(p.distance)
    : anchor
    ? haversineMeters(anchor.lat, anchor.lng, wgs.lat, wgs.lng)
    : undefined;

  const tags: string[] = [];
  if (priceLevel) tags.push(priceLevel);
  if (typeof p.tag === "string" && p.tag) {
    for (const t of p.tag.split(",").slice(0, 2)) {
      if (t.trim()) tags.push(t.trim());
    }
  }

  const media: PlaceMediaItem[] = (p.photos || [])
    .map((ph): PlaceMediaItem | null => {
      const rawUrl = typeof ph.url === "string" ? ph.url.trim() : "";
      if (!rawUrl) return null;
      const safeUrl = rawUrl.replace(/^http:\/\//i, "https://");
      const caption =
        typeof ph.title === "string" && ph.title.trim()
          ? ph.title.trim()
          : undefined;
      return { url: safeUrl, caption, kind: "photo" };
    })
    .filter((m): m is PlaceMediaItem => m !== null)
    .slice(0, 6);

  return {
    id: p.id || makeId("amap"),
    index,
    name: p.name,
    category: shortType.slice(0, 8),
    address,
    neighborhood: area,
    lat: wgs.lat,
    lng: wgs.lng,
    distanceMeters:
      distNum !== undefined && Number.isFinite(distNum)
        ? Math.round(distNum)
        : undefined,
    rating: Number.isFinite(ratingNum) && ratingNum > 0 ? ratingNum : undefined,
    priceLevel,
    openingHours,
    phone,
    media: media.length > 0 ? media : undefined,
    tags: tags.slice(0, 3),
    appleMapsUrl: buildAppleMapsUrl(p.name, wgs.lat, wgs.lng, address),
    googleMapsUrl: buildGoogleMapsUrl(p.name, wgs.lat, wgs.lng, address),
  };
}

const GENERIC_VENUE_STOPWORDS = new Set([
  "wine",
  "bar",
  "bistro",
  "shop",
  "cafe",
  "coffee",
  "restaurant",
  "hotel",
  "the",
  "and",
  "cocktail",
  "natural",
  "kitchen",
  "house",
  "room",
]);

function isMatchingVenueName(requested: string, candidate: string): boolean {
  const clean = (s: string) =>
    s
      .toLowerCase()
      .replace(/[()（）·•'"`’.,，&\-_/]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  const r = clean(requested);
  const c = clean(candidate);
  if (!r || !c) return false;

  const rLatin: string[] = (r.match(/[a-z0-9]{3,}/g) ?? []).filter(
    (t) => !GENERIC_VENUE_STOPWORDS.has(t)
  );
  const cLatin: string[] = c.match(/[a-z0-9]{2,}/g) ?? [];
  const cJoined = cLatin.join(" ");
  for (const tok of rLatin) {
    if (cLatin.includes(tok) || cJoined.includes(tok)) return true;
  }
  if (rLatin.length === 0) {
    const rShort: string[] = (r.match(/[a-z0-9]{2,}/g) ?? []).filter(
      (t) => !GENERIC_VENUE_STOPWORDS.has(t)
    );
    for (const tok of rShort) {
      if (cLatin.includes(tok)) return true;
    }
  }

  const rCjk = (r.match(/[\u4e00-\u9fa5]+/g) || [])
    .join("")
    .replace(/(餐酒馆|小酒馆|葡萄酒|自然酒|法式|意式|餐厅|酒吧|咖啡馆|咖啡|酒店|分店|店)/g, "");
  const cCjk = (c.match(/[\u4e00-\u9fa5]+/g) || []).join("");
  if (rCjk.length >= 2 && cCjk.length >= 2) {
    for (let i = 0; i <= rCjk.length - 2; i++) {
      if (cCjk.includes(rCjk.slice(i, i + 2))) return true;
    }
  }
  return false;
}

async function geocodeAmap(
  query: string,
  apiKey: string
): Promise<{ lat: number; lng: number; label: string; city?: string } | null> {
  const trimmed = query.trim();
  if (!trimmed) return null;

  try {
    const geoUrl = `https://restapi.amap.com/v3/geocode/geo?key=${encodeURIComponent(
      apiKey
    )}&address=${encodeURIComponent(trimmed)}`;
    const res = await fetch(geoUrl, { signal: AbortSignal.timeout(6000) });
    if (res.ok) {
      const d = (await res.json()) as {
        status?: string;
        geocodes?: Array<{
          formatted_address?: string;
          location?: string;
          city?: string | string[];
          district?: string | string[];
        }>;
      };
      const g = d.geocodes?.[0];
      if (d.status === "1" && g?.location) {
        const [lngStr, latStr] = g.location.split(",");
        const wgs = gcj02ToWgs84(parseFloat(lngStr), parseFloat(latStr));
        const cityStr = typeof g.city === "string" ? g.city : "";
        const distStr = typeof g.district === "string" ? g.district : "";
        return {
          lat: wgs.lat,
          lng: wgs.lng,
          label: g.formatted_address || [cityStr, distStr].filter(Boolean).join("") || trimmed,
          city: cityStr || undefined,
        };
      }
    }
  } catch {
    // try text search
  }

  try {
    const poiUrl = `https://restapi.amap.com/v3/place/text?key=${encodeURIComponent(
      apiKey
    )}&keywords=${encodeURIComponent(trimmed)}&offset=1`;
    const res = await fetch(poiUrl, { signal: AbortSignal.timeout(6000) });
    if (res.ok) {
      const d = (await res.json()) as {
        status?: string;
        pois?: Array<{ name?: string; location?: string; cityname?: string; adname?: string }>;
      };
      const p = d.pois?.[0];
      if (d.status === "1" && p?.location) {
        const [lngStr, latStr] = p.location.split(",");
        const wgs = gcj02ToWgs84(parseFloat(lngStr), parseFloat(latStr));
        return {
          lat: wgs.lat,
          lng: wgs.lng,
          label: [p.cityname, p.adname, p.name].filter(Boolean).join("·") || trimmed,
          city: p.cityname,
        };
      }
    }
  } catch {
    // ignore
  }
  return null;
}

export const geoAmapPlugin: GeoPlugin = {
  manifest: {
    id: "olsa.geo.amap",
    name: "高德地图 POI",
    shortName: "高德实时",
    version: "0.1.0",
    slot: "geo",
    tier: "enhanced",
    regions: ["CN"],
    authMode: "api_key",
    priority: 50,
    providesSignals: ["cn_verified_poi", "live_opening_hours", "local_rating", "price_tier"],
    description: "提供中国大陆精准门牌坐标（自动纠偏至 WGS-84）、本地评分、人均价位与实时营业时间。",
    upgradePitch: "接入高德 Web 服务 Key 后，国内找店自动核验精确门牌、营业状态、评分与人均，大幅降低扑空风险。",
    setupGuideUrl: "https://lbs.amap.com/dev/key/app",
    configFields: [
      {
        key: "apiKey",
        label: "高德 Web 服务 API Key",
        type: "secret",
        required: true,
        placeholder: "在高德开放平台申请 Web 服务 Key",
        helpText: "仅保存在本地 .data/olsa-config.json，用于国内地理编码与周边检索。",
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

  async geocode(query, ctx) {
    const key = ctx.settings.apiKey?.trim();
    if (!key) return null;
    return geocodeAmap(query, key);
  },

  async lookupPlace(name, city, ctx) {
    const apiKey = ctx.settings.apiKey?.trim();
    if (!apiKey || !name.trim()) return null;

    const trimmed = name.trim();
    const noParen = trimmed.replace(/[（(][^）)]*[）)]/g, " ").replace(/\s+/g, " ").trim();
    const variants: string[] = [trimmed];
    if (noParen && noParen !== trimmed) variants.push(noParen);
    const hasCjk = /[\u4e00-\u9fa5]/.test(noParen);
    const hasLatin = /[A-Za-z]{2,}/.test(noParen);
    if (hasCjk && hasLatin) {
      const cjkPart = noParen
        .replace(/[A-Za-z0-9'’&.\-·•()（）]+/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      const latinPart = noParen
        .replace(/[\u4e00-\u9fa5()（）·•]+/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      if (cjkPart.length >= 2) variants.push(cjkPart);
      if (latinPart.length >= 3) variants.push(latinPart);
    }

    let bestMatch: CanonicalPlace | null = null;
    let bestScore = -1;

    for (const kw of Array.from(new Set(variants))) {
      try {
        const params = new URLSearchParams({
          key: apiKey,
          keywords: kw,
          city: city.trim(),
          citylimit: "true",
          offset: "5",
          page: "1",
          extensions: "all",
        });
        const res = await fetch(
          `https://restapi.amap.com/v3/place/text?${params.toString()}`,
          { signal: AbortSignal.timeout(6500) }
        );
        if (!res.ok) continue;
        const data = (await res.json()) as { status?: string; pois?: RawAmapPoi[] };
        if (data.status !== "1" || !Array.isArray(data.pois)) continue;

        for (const raw of data.pois) {
          if (!raw.name) continue;
          if (!isMatchingVenueName(trimmed, raw.name)) continue;
          const parsed = parseAmapPoi(raw, 1);
          if (!parsed) continue;
          const score =
            (parsed.media?.length ? 4 : 0) +
            (parsed.rating !== undefined ? 2 : 0) +
            (parsed.openingHours ? 1 : 0) +
            (parsed.priceLevel ? 1 : 0);
          if (score > bestScore) {
            bestScore = score;
            bestMatch = parsed;
          }
        }
        if (bestMatch && bestScore >= 6) return bestMatch;
      } catch {
        // try next variant
      }
    }
    return bestMatch;
  },

  async searchPlaces(input, ctx) {
    const apiKey = ctx.settings.apiKey?.trim();
    if (!apiKey) {
      return {
        places: [],
        summaryText: "未配置高德 API Key。",
        signals: [],
        evidenceLevel: "live_api",
        degradedReason: "missing_key",
      };
    }

    let anchor: { lat: number; lng: number; label: string } | null = null;
    if (input.lat !== undefined && input.lng !== undefined) {
      anchor = { lat: input.lat, lng: input.lng, label: input.locationName || "当前定位" };
    } else if (input.locationName?.trim()) {
      const g = await geocodeAmap(input.locationName, apiKey);
      if (g) anchor = { lat: g.lat, lng: g.lng, label: input.locationName || g.label };
    } else if (input.query?.trim()) {
      const g = await geocodeAmap(input.query, apiKey);
      if (g) anchor = { lat: g.lat, lng: g.lng, label: g.label };
    }

    if (!anchor) {
      return {
        places: [],
        summaryText: "未能解析目标锚点坐标。",
        signals: [],
        evidenceLevel: "live_api",
      };
    }

    const radius = Math.min(Math.max(input.radiusMeters ?? 2000, 300), 10000);
    const offset = Math.min(Math.max(input.limit ?? 6, 1), 10);
    const params = new URLSearchParams({
      key: apiKey,
      location: `${anchor.lng.toFixed(6)},${anchor.lat.toFixed(6)}`,
      keywords: input.query,
      radius: String(radius),
      offset: String(offset),
      page: "1",
      extensions: "all",
    });

    const res = await fetch(
      `https://restapi.amap.com/v3/place/around?${params.toString()}`,
      { signal: AbortSignal.timeout(8000) }
    );
    if (!res.ok) {
      return {
        places: [],
        summaryText: `高德检索返回状态 ${res.status}。`,
        signals: [],
        evidenceLevel: "live_api",
      };
    }

    const data = (await res.json()) as {
      status?: string;
      pois?: RawAmapPoi[];
    };

    const places: CanonicalPlace[] = [];
    for (const p of data.pois || []) {
      const parsed = parseAmapPoi(p, places.length + 1, input.category, anchor);
      if (parsed) places.push(parsed);
    }

    const summaryText =
      places.length > 0
        ? places
            .map(
              (it) =>
                `${it.index}. ${it.name} [${it.category}] lat=${it.lat.toFixed(5)}, lng=${it.lng.toFixed(5)} 距锚点 ${it.distanceMeters ?? "?"}m${
                  it.rating ? ` | 评分 ${it.rating}` : ""
                }${it.priceLevel ? ` | ${it.priceLevel}` : ""}${
                  it.openingHours ? ` | 营业 ${it.openingHours}` : ""
                }${it.address ? ` | 地址 ${it.address}` : ""}`
            )
            .join("\n")
        : `高德在 ${anchor.label} 附近暂未命中 "${input.query}"。`;

    return {
      places,
      anchor,
      summaryText,
      signals: ["cn_verified_poi", "live_opening_hours", "local_rating", "price_tier"],
      evidenceLevel: "live_api",
    };
  },
};
