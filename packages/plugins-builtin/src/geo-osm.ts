import type { CanonicalPlace, GeoPlugin } from "@olsa/core";
import {
  USER_AGENT,
  buildAppleMapsUrl,
  buildGoogleMapsUrl,
  categoryLabel,
  geocodeOpenSource,
  haversineMeters,
} from "./shared/geo-utils";

const CHAIN_FASTFOOD_RE =
  /(麦当劳|mcdonald|肯德基|kfc|汉堡王|burger\s*king|必胜客|pizza\s*hut|赛百味|subway|星巴克|starbucks|德克士|华莱士|luckin|瑞幸)/i;

function categoryToOverpassFilter(category?: string, query = ""): string[] {
  const wantsFastFood = /(快餐|汉堡|burger|fast\s*food|麦当劳|kfc|肯德基|星巴克|starbucks)/i.test(query);
  switch (category) {
    case "food":
      return [
        wantsFastFood
          ? '["amenity"~"restaurant|fast_food|bistro|izakaya"]'
          : '["amenity"~"restaurant|bistro|izakaya"]',
      ];
    case "cafe":
      return ['["amenity"="cafe"]'];
    case "bar":
      return ['["amenity"~"bar|pub|nightclub"]'];
    case "hotel":
      return ['["tourism"~"hotel|boutique_hotel|guest_house"]'];
    case "sight":
      return ['["tourism"~"attraction|museum|gallery|viewpoint"]'];
    default:
      return [
        '["amenity"~"restaurant|cafe|bar|pub"]',
        '["tourism"~"attraction|museum|hotel"]',
      ];
  }
}

function normalizeName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]/g, "");
}

async function fetchPhotonPOIs(
  query: string,
  anchor: { lat: number; lng: number; label: string },
  limit = 8
): Promise<CanonicalPlace[]> {
  try {
    const params = new URLSearchParams({
      q: `${query} ${anchor.label}`,
      lat: String(anchor.lat),
      lon: String(anchor.lng),
      limit: String(limit),
    });
    const res = await fetch(`https://photon.komoot.io/api/?${params.toString()}`, {
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "application/json",
        "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
      },
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      features?: Array<{
        geometry?: { coordinates?: [number, number] };
        properties?: {
          osm_id?: number;
          name?: string;
          osm_key?: string;
          osm_value?: string;
          housenumber?: string;
          street?: string;
          district?: string;
          locality?: string;
          city?: string;
        };
      }>;
    };

    return (data.features || [])
      .filter((f) => f.properties?.name && f.geometry?.coordinates)
      .map((f, idx) => {
        const p = f.properties!;
        const [lng, lat] = f.geometry!.coordinates!;
        const addr =
          [p.housenumber, p.street].filter(Boolean).join(" ") || p.district || p.city;
        return {
          id: `photon_${p.osm_id ?? idx}_${idx}`,
          index: idx + 1,
          name: p.name!,
          category: categoryLabel(p.osm_value || p.osm_key),
          address: addr,
          neighborhood: p.locality || p.district || p.city || anchor.label,
          lat,
          lng,
          distanceMeters: Math.round(haversineMeters(anchor.lat, anchor.lng, lat, lng)),
          tags: [categoryLabel(p.osm_value)].filter(Boolean),
          appleMapsUrl: buildAppleMapsUrl(p.name!, lat, lng),
          googleMapsUrl: buildGoogleMapsUrl(p.name!, lat, lng),
        };
      });
  } catch {
    return [];
  }
}

async function fetchOverpassPOIs(
  anchor: { lat: number; lng: number; label: string },
  category: string | undefined,
  radiusMeters: number,
  rawQuery = ""
): Promise<CanonicalPlace[]> {
  const safeRadius = Math.min(Math.max(radiusMeters, 300), 2500);
  const filters = categoryToOverpassFilter(category, rawQuery);
  const unionLines = filters
    .map((f) => `node${f}["name"](around:${safeRadius},${anchor.lat},${anchor.lng});`)
    .join("\n");
  const query = `[out:json][timeout:6];(\n${unionLines}\n);out body 30;`;

  try {
    const res = await fetch("https://overpass-api.de/api/interpreter", {
      method: "POST",
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: `data=${encodeURIComponent(query)}`,
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      elements?: Array<{
        id: number;
        lat?: number;
        lon?: number;
        tags?: Record<string, string>;
      }>;
    };

    const items: CanonicalPlace[] = [];
    for (const el of data.elements || []) {
      const tags = el.tags || {};
      const name = tags.name;
      if (!name || el.lat === undefined || el.lon === undefined) continue;
      const cuisine = tags.cuisine?.replace(/;/g, " / ");
      const address = [tags["addr:housenumber"], tags["addr:street"]]
        .filter(Boolean)
        .join(" ");
      const richTags: string[] = [];
      if (cuisine) richTags.push(cuisine.split(" / ")[0]);
      if (tags.outdoor_seating === "yes") richTags.push("户外座");
      if (tags.reservation === "required" || tags.reservation === "yes") richTags.push("建议预约");
      if (tags.opening_hours) richTags.push("含营业时间");
      if (tags.website) richTags.push("含官网");

      items.push({
        id: `osm_${el.id}`,
        index: items.length + 1,
        name,
        category: categoryLabel(tags.amenity || tags.tourism || category),
        cuisine,
        address: address || tags["addr:suburb"] || undefined,
        neighborhood: tags["addr:suburb"] || tags["addr:city"] || anchor.label,
        lat: el.lat,
        lng: el.lon,
        distanceMeters: Math.round(haversineMeters(anchor.lat, anchor.lng, el.lat, el.lon)),
        openingHours: tags.opening_hours,
        phone: tags.phone || tags["contact:phone"],
        website: tags.website || tags["contact:website"],
        tags: richTags.slice(0, 3),
        appleMapsUrl: buildAppleMapsUrl(name, el.lat, el.lon),
        googleMapsUrl: buildGoogleMapsUrl(name, el.lat, el.lon),
      });
    }
    return items;
  } catch {
    return [];
  }
}

export const geoOsmPlugin: GeoPlugin = {
  manifest: {
    id: "olsa.geo.osm",
    name: "OSM Overpass + Photon（开源兜底）",
    shortName: "OSM 开源地图",
    version: "0.1.0",
    slot: "geo",
    tier: "fallback",
    regions: ["GLOBAL", "CN", "JP", "US", "EU"],
    authMode: "zero_key",
    priority: 10,
    providesSignals: ["basic_coords", "open_poi_candidates"],
    description: "零密钥可用的全球开源地理编码与附近门店检索，作为所有地区的默认兜底底座。",
    upgradePitch: "默认免 Key 已启用，保证任何地区都能立即起步。",
    defaultEnabled: true,
  },

  isReady() {
    return true;
  },

  getAuthState() {
    return "zero_key";
  },

  async geocode(query, _ctx, bias) {
    return geocodeOpenSource(query, bias);
  },

  async searchPlaces(input) {
    const limit = Math.min(Math.max(input.limit ?? 6, 1), 10);
    const radius = input.radiusMeters ?? 1800;

    let anchor: { lat: number; lng: number; label: string } | null = null;
    if (input.lat !== undefined && input.lng !== undefined) {
      anchor = {
        lat: input.lat,
        lng: input.lng,
        label: input.locationName || "当前定位",
      };
    } else if (input.locationName?.trim()) {
      const geo = await geocodeOpenSource(input.locationName);
      if (geo) anchor = { lat: geo.lat, lng: geo.lng, label: input.locationName || geo.label };
    } else if (input.query?.trim()) {
      const geo = await geocodeOpenSource(input.query);
      if (geo) anchor = { lat: geo.lat, lng: geo.lng, label: geo.label };
    }

    if (!anchor) {
      return {
        places: [],
        summaryText: "尚未获取到具体城市或定位坐标，请先向用户确认目标城市/商圈。",
        signals: [],
        evidenceLevel: "live_api",
        degradedReason: "no_anchor",
      };
    }

    const [photonItems, overpassItems] = await Promise.all([
      fetchPhotonPOIs(input.query, anchor, 8),
      fetchOverpassPOIs(anchor, input.category, radius, input.query),
    ]);

    const wantsChain = CHAIN_FASTFOOD_RE.test(input.query);
    const seen = new Map<string, CanonicalPlace>();
    const keywords = input.query
      .toLowerCase()
      .split(/[\s,+/]+/)
      .filter((k) => k.length >= 2);

    const sortedOverpass = [...overpassItems].sort((a, b) => {
      const hay = (p: CanonicalPlace) =>
        `${p.name} ${p.cuisine ?? ""} ${p.tags.join(" ")}`.toLowerCase();
      const matchCount = (p: CanonicalPlace) =>
        keywords.reduce((acc, kw) => (hay(p).includes(kw) ? acc + 4 : acc), 0);
      const metaScore = (p: CanonicalPlace) =>
        (p.openingHours ? 2 : 0) + (p.website ? 2 : 0) + (p.cuisine ? 1 : 0);
      return matchCount(b) + metaScore(b) - (matchCount(a) + metaScore(a));
    });

    for (const item of [...sortedOverpass, ...photonItems]) {
      if ((item.distanceMeters ?? 0) > Math.max(radius * 2.5, 4500)) continue;
      if (!wantsChain && CHAIN_FASTFOOD_RE.test(item.name)) continue;
      const key = normalizeName(item.name);
      if (!key) continue;
      if (!seen.has(key)) {
        seen.set(key, item);
      } else {
        const existing = seen.get(key)!;
        seen.set(key, {
          ...existing,
          openingHours: existing.openingHours || item.openingHours,
          website: existing.website || item.website,
          phone: existing.phone || item.phone,
          cuisine: existing.cuisine || item.cuisine,
          address: existing.address || item.address,
        });
      }
    }

    const places = Array.from(seen.values())
      .slice(0, limit)
      .map((it, idx) => ({ ...it, index: idx + 1 }));

    const summaryText =
      places.length > 0
        ? places
            .map(
              (it) =>
                `${it.index}. ${it.name} [${it.category}${it.cuisine ? ` · ${it.cuisine}` : ""}] lat=${it.lat.toFixed(5)}, lng=${it.lng.toFixed(5)} 距锚点 ${it.distanceMeters ?? "?"}m${
                  it.openingHours ? ` | 营业: ${it.openingHours}` : ""
                }${it.website ? ` | 官网: ${it.website}` : ""}${
                  it.address ? ` | 地址: ${it.address}` : ""
                }`
            )
            .join("\n")
        : `在 ${anchor.label} 附近暂未命中 "${input.query}" 的开源 POI 候选（可结合 mine_reviews 找到靠谱门店后调 present_places 落图）。`;

    return {
      places,
      anchor,
      summaryText,
      signals: places.length > 0 ? ["basic_coords", "open_poi_candidates"] : ["basic_coords"],
      evidenceLevel: "live_api",
    };
  },
};
