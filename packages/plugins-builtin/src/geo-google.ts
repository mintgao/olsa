import type { CanonicalPlace, GeoPlugin } from "@olsa/core";
import {
  buildAppleMapsUrl,
  buildGoogleMapsUrl,
  categoryLabel,
  geocodeOpenSource,
  haversineMeters,
  makeId,
} from "./shared/geo-utils";

function mapPriceLevel(level?: string): string | undefined {
  switch (level) {
    case "PRICE_LEVEL_FREE":
      return "免费";
    case "PRICE_LEVEL_INEXPENSIVE":
      return "$";
    case "PRICE_LEVEL_MODERATE":
      return "$$";
    case "PRICE_LEVEL_EXPENSIVE":
      return "$$$";
    case "PRICE_LEVEL_VERY_EXPENSIVE":
      return "$$$$";
    default:
      return undefined;
  }
}

export const geoGooglePlugin: GeoPlugin = {
  manifest: {
    id: "olsa.geo.google",
    name: "Google Places (New)",
    shortName: "Google Places",
    version: "0.1.0",
    slot: "geo",
    tier: "enhanced",
    regions: ["GLOBAL", "JP", "US", "EU"],
    authMode: "api_key",
    priority: 45,
    providesSignals: ["global_verified_poi", "live_opening_hours", "local_rating", "price_tier"],
    description: "海外城市最全的实时门店库，含当日开关门状态、评分样本量、价位与精选评论。",
    upgradePitch: "接入 Google Places API Key 后，海外找店可实时核验当日营业状态、高分门槛与价位。",
    setupGuideUrl: "https://console.cloud.google.com/apis/library/places-backend.googleapis.com",
    configFields: [
      {
        key: "apiKey",
        label: "Google Places API Key",
        type: "secret",
        required: true,
        placeholder: "AIza...",
        helpText: "建议在 Google Cloud 启用 Places API (New) 并设置配额上限。",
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

  async lookupPlace(name, city, ctx) {
    const out = await this.searchPlaces(
      { query: name, locationName: city, limit: 1 },
      ctx
    );
    return out.places[0] || null;
  },

  async searchPlaces(input, ctx) {
    const apiKey = ctx.settings.apiKey?.trim();
    if (!apiKey) {
      return {
        places: [],
        summaryText: "未配置 Google Places API Key。",
        signals: [],
        evidenceLevel: "live_api",
        degradedReason: "missing_key",
      };
    }

    let anchor: { lat: number; lng: number; label: string } | null = null;
    if (input.lat !== undefined && input.lng !== undefined) {
      anchor = { lat: input.lat, lng: input.lng, label: input.locationName || "当前定位" };
    } else if (input.locationName?.trim()) {
      const g = await geocodeOpenSource(input.locationName);
      if (g) anchor = { lat: g.lat, lng: g.lng, label: input.locationName || g.label };
    }

    const body: Record<string, unknown> = {
      textQuery: input.locationName ? `${input.query} in ${input.locationName}` : input.query,
      maxResultCount: Math.min(input.limit ?? 6, 10),
    };
    if (anchor) {
      body.locationBias = {
        circle: {
          center: { latitude: anchor.lat, longitude: anchor.lng },
          radius: Math.min(input.radiusMeters ?? 2000, 50000),
        },
      };
    }

    const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": apiKey,
        "X-Goog-FieldMask":
          "places.id,places.displayName,places.formattedAddress,places.location,places.rating,places.userRatingCount,places.priceLevel,places.currentOpeningHours,places.websiteUri,places.googleMapsUri,places.editorialSummary,places.primaryType,places.reviews",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(9000),
    });
    if (!res.ok) {
      return {
        places: [],
        summaryText: `Google Places 返回状态 ${res.status}。`,
        signals: [],
        evidenceLevel: "live_api",
      };
    }

    const data = (await res.json()) as {
      places?: Array<{
        id: string;
        displayName?: { text?: string };
        formattedAddress?: string;
        location?: { latitude: number; longitude: number };
        rating?: number;
        userRatingCount?: number;
        priceLevel?: string;
        currentOpeningHours?: { openNow?: boolean; weekdayDescriptions?: string[] };
        websiteUri?: string;
        googleMapsUri?: string;
        editorialSummary?: { text?: string };
        primaryType?: string;
        reviews?: Array<{ text?: { text?: string } }>;
      }>;
    };

    const places: CanonicalPlace[] = (data.places || [])
      .filter((p) => p.location && p.displayName?.text)
      .map((p, idx) => {
        const lat = p.location!.latitude;
        const lng = p.location!.longitude;
        const name = p.displayName!.text!;
        const dist = anchor
          ? Math.round(haversineMeters(anchor.lat, anchor.lng, lat, lng))
          : undefined;
        const tags: string[] = [];
        if (p.currentOpeningHours?.openNow === true) tags.push("营业中");
        if (p.currentOpeningHours?.openNow === false) tags.push("已打烊");
        const pl = mapPriceLevel(p.priceLevel);
        if (pl) tags.push(pl);

        return {
          id: p.id || makeId("gpoi"),
          index: idx + 1,
          name,
          category: categoryLabel(p.primaryType || input.category),
          address: p.formattedAddress,
          neighborhood: anchor?.label || input.locationName,
          lat,
          lng,
          distanceMeters: dist,
          rating: p.rating,
          reviewCount: p.userRatingCount,
          priceLevel: pl,
          openingHours: p.currentOpeningHours?.weekdayDescriptions?.[0],
          website: p.websiteUri,
          editorialSummary: p.editorialSummary?.text,
          communitySnippet: p.reviews?.[0]?.text?.text?.slice(0, 140),
          tags,
          appleMapsUrl: buildAppleMapsUrl(name, lat, lng, p.formattedAddress),
          googleMapsUrl: p.googleMapsUri || buildGoogleMapsUrl(name, lat, lng, p.formattedAddress),
        };
      });

    const summaryText =
      places.length > 0
        ? places
            .map(
              (it) =>
                `${it.index}. ${it.name} (${it.category}, lat=${it.lat.toFixed(5)}, lng=${it.lng.toFixed(5)}, ${it.distanceMeters ?? "?"}m, 评分 ${it.rating ?? "N/A"}/${it.reviewCount ?? 0}, ${it.priceLevel ?? ""}) — ${it.editorialSummary || it.communitySnippet || it.address || ""}`
            )
            .join("\n")
        : "Google Places 未返回匹配候选。";

    return {
      places,
      anchor: anchor || undefined,
      summaryText,
      signals: ["global_verified_poi", "live_opening_hours", "local_rating", "price_tier"],
      evidenceLevel: "live_api",
    };
  },
};
