import type { CoreToolDefinition } from "./llm-client";
import { detectRegion, type PluginRegistry } from "../registry/plugin-registry";
import type {
  CanonicalOffer,
  CanonicalPlace,
  LocationAnchor,
  OfferDeckCard,
  OfferKind,
  OfferPriceScope,
  OlsaCard,
  POIDeckCard,
  RegionTag,
  SessionState,
} from "../schema/domain";
import type { TurnTelemetry } from "../schema/telemetry";
import type {
  CheckRealityInput,
  CompareHotelInput,
  GeoGeocodeResult,
  GeoSearchInput,
  MineReviewsInput,
  PlanItineraryInput,
} from "../plugin/types";
import {
  applySessionStatePatch,
  recordPresentedPlacesInState,
  type SessionStatePatch,
} from "../state/session-state";

export const CORE_TOOL_DEFINITIONS: CoreToolDefinition[] = [
  {
    name: "search_places",
    label: "初筛候选门店与坐标",
    description:
      "Retrieve raw POI candidates near a neighborhood or GPS coordinate using the highest-priority active Geo plugin for the target region. Does NOT emit a UI card — after verifying reviews, call present_places to display the curated map card.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Keywords e.g. 'jazz bar', 'bistro', 'ramen'" },
        locationName: { type: "string", description: "Neighborhood + city e.g. '静安寺 上海' or 'West Village, New York'" },
        lat: { type: "number" },
        lng: { type: "number" },
        category: { type: "string", enum: ["food", "cafe", "bar", "hotel", "sight", "any"] },
        radiusMeters: { type: "number" },
        limit: { type: "number" },
      },
      required: ["query"],
    },
  },
  {
    name: "present_places",
    label: "生成精准对齐的推荐地点卡",
    description:
      "Render the final curated modular Place Card matching the EXACT places you recommend in your prose (same names, same order 1..N). Hard facts (real venue photos, exact coordinates, rating, price, opening hours, phone) are automatically hydrated from search_places when names match; focus on filling soft decision slots (highlight, caveat, trustBadges when unrated, verifyStatus, displayMode).",
    parameters: {
      type: "object",
      properties: {
        title: { type: "string", description: "Short card title e.g. '静安寺 · 安静自然酒小馆'" },
        city: { type: "string", description: "City name e.g. '上海' or 'Tokyo'" },
        displayMode: {
          type: "string",
          enum: ["explore", "narrow", "action"],
          description:
            "explore: turn-1 broad discovery (map expanded, compact list); narrow: follow-up comparing 1-3 finalists (map collapsed, caveats expanded); action: single-venue verification/booking closure (status bar + direct call/ask script).",
        },
        anchorLabel: { type: "string" },
        anchorLat: { type: "number" },
        anchorLng: { type: "number" },
        places: {
          type: "array",
          items: {
            type: "object",
            properties: {
              name: { type: "string" },
              category: { type: "string" },
              address: { type: "string" },
              neighborhood: { type: "string" },
              lat: { type: "number" },
              lng: { type: "number" },
              rating: { type: "number" },
              priceLevel: { type: "string" },
              openingHours: { type: "string" },
              phone: { type: "string" },
              website: { type: "string" },
              highlight: {
                type: "string",
                description: "One concrete query-grounded reason why THIS place fits the user's exact request",
              },
              caveat: {
                type: "string",
                description: "One honest tradeoff, wait-time, noise, or booking warning",
              },
              trustBadges: {
                type: "array",
                items: { type: "string" },
                description: "1-2 short credibility tags (e.g. '自然酒专卖', '本地口碑老店') used especially when numeric rating is absent",
              },
              verifyStatus: {
                type: "string",
                enum: ["open_verified", "check_before_go", "closed_warning"],
              },
              askScript: {
                type: "string",
                description: "Optional concise verification question to ask when calling/booking (especially for action mode)",
              },
              tags: { type: "array", items: { type: "string" } },
            },
            required: ["name", "category"],
          },
        },
      },
      required: ["title", "city", "places"],
    },
  },
  {
    name: "mine_reviews",
    label: "挖掘真实口碑与避雷信号",
    description:
      "Search balanced community discussions and local reviews via the highest-priority active Reviews plugin to verify reputation, signature items, wait times, and pitfalls.",
    parameters: {
      type: "object",
      properties: {
        placeOrTopic: { type: "string" },
        city: { type: "string" },
        focus: { type: "string" },
      },
      required: ["placeOrTopic", "city"],
    },
  },
  {
    name: "plan_itinerary",
    label: "规划防折返空间路线与天气",
    description:
      "Build a day-by-day anti-backtracking spatial itinerary with real walking/driving polylines, leg travel times, weather forecasts, and maps export via the active Routing plugin.",
    parameters: {
      type: "object",
      properties: {
        city: { type: "string" },
        title: { type: "string" },
        travelMode: { type: "string", enum: ["foot", "driving"] },
        days: {
          type: "array",
          items: {
            type: "object",
            properties: {
              dayNumber: { type: "number" },
              theme: { type: "string" },
              date: { type: "string" },
              stops: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    name: { type: "string" },
                    lat: { type: "number" },
                    lng: { type: "number" },
                    address: { type: "string" },
                    timeSlot: { type: "string" },
                    durationMins: { type: "number" },
                    category: { type: "string" },
                    tip: { type: "string" },
                    backupOption: { type: "string" },
                  },
                  required: ["name", "tip"],
                },
              },
            },
            required: ["dayNumber", "theme", "stops"],
          },
        },
      },
      required: ["city", "title", "days"],
    },
  },
  {
    name: "compare_hotel_prices",
    label: "执行四层酒店比价",
    description:
      "Run multi-channel hotel price comparison (entity -> room tier -> cancellation policy -> channel total price) via the highest-priority active Hotel Commerce plugin.",
    parameters: {
      type: "object",
      properties: {
        hotelName: { type: "string" },
        city: { type: "string" },
        checkIn: { type: "string", description: "YYYY-MM-DD" },
        checkOut: { type: "string", description: "YYYY-MM-DD" },
        adults: { type: "number" },
        roomPreference: { type: "string" },
        replacePrevious: { type: "boolean" },
      },
      required: ["hotelName", "city"],
    },
  },
  {
    name: "check_reality",
    label: "核验天气、日落与官网实况",
    description:
      "Verify live city weather/sunset and optionally parse structured JSON-LD hours/rules from an official venue URL via the active Reality plugin.",
    parameters: {
      type: "object",
      properties: {
        city: { type: "string" },
        url: { type: "string" },
      },
      required: ["city"],
    },
  },
  {
    name: "update_user_memory",
    label: "更新长期个人偏好记忆",
    description:
      "Persist a newly learned long-term personal preference (loyalty status, diet restriction, budget rule, walking pace) into the user's local taste profile.",
    parameters: {
      type: "object",
      properties: {
        section: { type: "string" },
        note: { type: "string" },
      },
      required: ["section", "note"],
    },
  },
  {
    name: "present_offers",
    label: "生成交易报价对比卡",
    description:
      "Render a structured interactive Offer Comparison Card (the OLSA Offer Primitive) for flights, trains, car rentals, dining deals, or multi-option bookings retrieved from external MCPs or tools. Always preserve exact upstream prices, currencies, priceScope, fulfillment terms (baggage/cancellation/direct), and verbatim https bookingUrl.",
    parameters: {
      type: "object",
      properties: {
        kind: {
          type: "string",
          enum: ["flight", "hotel", "train", "car_rental", "dining_deal", "general"],
        },
        title: {
          type: "string",
          description: "Short card title, e.g. '上海 → 东京 2027-01-15 直飞对比'",
        },
        subtitle: {
          type: "string",
          description: "Key trip parameters, e.g. '1 成人 · 经济舱 · 单程 · 当地时间'",
        },
        sourceLabel: {
          type: "string",
          description: "Upstream data source label, e.g. 'Kiwi.com MCP' or 'Trip.com MCP'",
        },
        priceDisclaimer: {
          type: "string",
          description: "Honest P1 price disclaimer, e.g. '参考价，最终含税价与退改规则以预订页为准'",
        },
        items: {
          type: "array",
          items: {
            type: "object",
            properties: {
              provider: { type: "string", description: "Carrier / merchant / channel e.g. '东航 MU8631'" },
              title: { type: "string", description: "Main route/offer headline e.g. '虹桥 SHA 09:00 → 羽田 HND 12:30'" },
              subtitle: { type: "string", description: "Duration / cabin / room / car class" },
              priceAmount: { type: "number", description: "Numeric price for interactive sorting" },
              currency: { type: "string", description: "ISO currency code e.g. CNY, EUR, USD" },
              priceFormatted: { type: "string", description: "Display price e.g. '¥5,636' or '223 EUR'" },
              priceScope: {
                type: "string",
                enum: ["live_verified", "guest_public", "member_logged_in", "cached_reference"],
              },
              isDirect: { type: "boolean", description: "True if nonstop/direct flight or train" },
              recommended: { type: "boolean", description: "True for top recommended option" },
              fulfillmentBadges: {
                type: "array",
                items: { type: "string" },
                description: "2-4 crisp badges e.g. ['直飞', '含1件托运', '白天时段']",
              },
              verdict: { type: "string", description: "One crisp decision takeaway" },
              caveat: { type: "string", description: "Honest pitfall/tradeoff warning e.g. red-eye, no checked bag" },
              bookingUrl: { type: "string", description: "Verbatim upstream https booking link" },
            },
            required: ["provider", "title", "priceFormatted", "priceScope"],
          },
        },
      },
      required: ["kind", "title", "sourceLabel", "items"],
    },
  },
  {
    name: "update_session_state",
    label: "同步多轮约束与候选状态",
    description:
      "Update the structured multi-turn SessionState ledger (add/remove active hard constraints, mark eliminated places with reasons, or record verified cross-turn facts) to guarantee Pillar-4 multi-turn continuity.",
    parameters: {
      type: "object",
      properties: {
        targetCity: { type: "string" },
        addConstraints: { type: "array", items: { type: "string" } },
        removeConstraints: { type: "array", items: { type: "string" } },
        eliminateCandidates: {
          type: "array",
          items: {
            type: "object",
            properties: {
              name: { type: "string" },
              reason: { type: "string" },
            },
            required: ["name", "reason"],
          },
        },
        addVerifiedFacts: {
          type: "array",
          items: {
            type: "object",
            properties: {
              entity: { type: "string" },
              fact: { type: "string" },
              source: { type: "string" },
            },
            required: ["entity", "fact", "source"],
          },
        },
      },
    },
  },
];

export function formatToolLabel(name: string, args?: Record<string, unknown>): string {
  const base = CORE_TOOL_DEFINITIONS.find((t) => t.name === name)?.label || name;
  const pick = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  let target = "";
  if (name === "compare_hotel_prices") target = pick(args?.hotelName);
  else if (name === "mine_reviews") target = pick(args?.placeOrTopic);
  else if (name === "search_places") target = pick(args?.query);
  else if (name === "present_places") target = pick(args?.title);
  else if (name === "present_offers") target = pick(args?.title);
  else if (name === "plan_itinerary") target = pick(args?.title) || pick(args?.city);
  else if (name === "check_reality") target = pick(args?.city);
  else if (name === "update_user_memory") target = pick(args?.section);
  else if (name === "update_session_state") target = pick(args?.targetCity);

  if (!target) return base;
  const shortBase: Record<string, string> = {
    compare_hotel_prices: "酒店比价",
    mine_reviews: "口碑检索",
    search_places: "初筛候选",
    present_places: "生成地图卡",
    present_offers: "生成报价卡",
    plan_itinerary: "路线规划",
    check_reality: "核验实况",
    update_user_memory: "更新记忆",
    update_session_state: "同步多轮状态",
  };
  const combined = `${shortBase[name] || base} · ${target}`;
  return combined.length > 28 ? `${combined.slice(0, 27)}…` : combined;
}

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

async function geocodeViaRegistry(
  registry: PluginRegistry,
  query: string,
  region: RegionTag,
  bias?: { lat: number; lng: number }
): Promise<GeoGeocodeResult | null> {
  const geoPlugins = registry.resolveGeo(region);
  for (const { plugin, ctx } of geoPlugins) {
    if (!plugin.geocode) continue;
    try {
      const res = await plugin.geocode(query, ctx, bias);
      if (res) return res;
    } catch {
      // try next fallback geo plugin
    }
  }
  return null;
}

async function lookupPlaceViaRegistry(
  registry: PluginRegistry,
  name: string,
  city: string,
  region: RegionTag
): Promise<CanonicalPlace | null> {
  const geoPlugins = registry.resolveGeo(region);
  for (const { plugin, ctx } of geoPlugins) {
    if (!plugin.lookupPlace) continue;
    try {
      const res = await plugin.lookupPlace(name, city, ctx);
      if (res) return res;
    } catch {
      // try next geo plugin
    }
  }
  return null;
}

export interface ToolExecutionContext {
  registry: PluginRegistry;
  telemetry: TurnTelemetry;
  sessionState: SessionState;
  retrievedPlacesCache?: CanonicalPlace[];
  anchor?: LocationAnchor | null;
  onSessionStateChange: (next: SessionState) => void;
}

function normalizePlaceNameKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]/g, "");
}

function findCachedPlaceMatch(
  name: string,
  cache?: CanonicalPlace[]
): CanonicalPlace | undefined {
  if (!cache || cache.length === 0) return undefined;
  const target = normalizePlaceNameKey(name);
  if (!target) return undefined;
  // 1. Exact normalized match
  const exact = cache.find((p) => normalizePlaceNameKey(p.name) === target);
  if (exact) return exact;
  // 2. Substring match (e.g. "欢桃餐酒馆" matching "欢桃餐酒馆 Eatery & Bistro")
  return cache.find((p) => {
    const k = normalizePlaceNameKey(p.name);
    return k.length >= 2 && target.length >= 2 && (k.includes(target) || target.includes(k));
  });
}

export async function executeCoreTool(
  name: string,
  rawArgs: Record<string, unknown>,
  execCtx: ToolExecutionContext
): Promise<{ text: string; card?: OlsaCard; pluginId?: string }> {
  const { registry, telemetry, anchor } = execCtx;

  const updateRegionFrom = (hint?: string) => {
    if (!hint) return telemetry.targetRegion;
    const detected = detectRegion(hint, anchor);
    if (detected !== "GLOBAL" || !telemetry.targetCity) {
      telemetry.targetRegion = detected;
    }
    return detected;
  };

  switch (name) {
    case "search_places": {
      const input = rawArgs as unknown as GeoSearchInput;
      const hint = [input.locationName, input.query].filter(Boolean).join(" ");
      const region = updateRegionFrom(hint);
      if (input.locationName) telemetry.targetCity = input.locationName;
      if (!telemetry.archetypes.includes("discover_poi")) {
        telemetry.archetypes.push("discover_poi");
      }

      const candidates = registry.resolveGeo(region);
      if (candidates.length === 0) {
        return { text: "当前未挂载任何可用的 Geo 地图插件，请先在能力中心启用至少一个地图插件。" };
      }

      let lastText = "未检索到匹配地点。";
      let usedPluginId: string | undefined;

      for (const { plugin, ctx, authState } of candidates) {
        try {
          const out = await plugin.searchPlaces(input, ctx);
          usedPluginId = plugin.manifest.id;
          telemetry.invocations.push({
            slot: "geo",
            pluginId: plugin.manifest.id,
            pluginName: plugin.manifest.name,
            tier: plugin.manifest.tier,
            authState,
            signals: out.signals,
            ok: out.places.length > 0,
            degradedReason: out.degradedReason,
          });
          for (const sig of out.signals) telemetry.yieldedSignals.add(sig);
          if (out.places.length > 0) {
            if (execCtx.retrievedPlacesCache) {
              execCtx.retrievedPlacesCache.push(...out.places);
            }
            return {
              text: `[来源插件：${plugin.manifest.name}]\n${out.summaryText}`,
              pluginId: plugin.manifest.id,
            };
          }
          lastText = out.summaryText;
        } catch (err) {
          telemetry.invocations.push({
            slot: "geo",
            pluginId: plugin.manifest.id,
            pluginName: plugin.manifest.name,
            tier: plugin.manifest.tier,
            authState,
            signals: [],
            ok: false,
            degradedReason: err instanceof Error ? err.message : "geo error",
          });
        }
      }
      return { text: lastText, pluginId: usedPluginId };
    }

    case "present_places": {
      const input = rawArgs as unknown as {
        title: string;
        city: string;
        displayMode?: "explore" | "narrow" | "action";
        anchorLabel?: string;
        anchorLat?: number;
        anchorLng?: number;
        places: Array<{
          name: string;
          category: string;
          address?: string;
          neighborhood?: string;
          lat?: number;
          lng?: number;
          rating?: number;
          priceLevel?: string;
          openingHours?: string;
          phone?: string;
          website?: string;
          highlight?: string;
          caveat?: string;
          trustBadges?: string[];
          verifyStatus?: "open_verified" | "check_before_go" | "closed_warning";
          askScript?: string;
          tags?: string[];
        }>;
      };
      const region = updateRegionFrom(input.city);
      telemetry.targetCity = input.city;
      if (!telemetry.archetypes.includes("discover_poi")) {
        telemetry.archetypes.push("discover_poi");
      }

      const activeGeo = registry.resolveGeo(region)[0];
      const activeReview = registry.resolveReviews(region)[0];

      let anchorLat = input.anchorLat;
      let anchorLng = input.anchorLng;
      let anchorLabel = input.anchorLabel || input.city;

      if (anchorLat === undefined || anchorLng === undefined) {
        const cityGeo = await geocodeViaRegistry(registry, input.city, region);
        if (cityGeo) {
          anchorLat = cityGeo.lat;
          anchorLng = cityGeo.lng;
          anchorLabel = input.anchorLabel || cityGeo.label || input.city;
        }
      }

      const maxDistMeters = 35000;
      const isNearAnchor = (lat: number, lng: number) =>
        anchorLat === undefined ||
        anchorLng === undefined ||
        haversineMeters(anchorLat, anchorLng, lat, lng) <= maxDistMeters;

      const resolved = await Promise.all(
        (input.places || []).slice(0, 6).map(async (p, idx): Promise<CanonicalPlace | null> => {
          let cached = findCachedPlaceMatch(p.name, execCtx.retrievedPlacesCache);
          // If the venue came from mine_reviews (not search_places) or lacks photos/rating,
          // automatically hydrate live hard facts (photos, rating, price, hours, phone, coords)
          // from the highest-priority active Geo plugin!
          if (!cached || (!cached.media?.length && cached.rating === undefined)) {
            const lookedUp = await lookupPlaceViaRegistry(
              registry,
              p.name,
              input.city,
              region
            );
            if (lookedUp && isNearAnchor(lookedUp.lat, lookedUp.lng)) {
              cached = cached
                ? {
                    ...cached,
                    ...lookedUp,
                    media: lookedUp.media?.length ? lookedUp.media : cached.media,
                    rating: lookedUp.rating ?? cached.rating,
                    priceLevel: lookedUp.priceLevel || cached.priceLevel,
                    openingHours: lookedUp.openingHours || cached.openingHours,
                    phone: lookedUp.phone || cached.phone,
                    address: lookedUp.address || cached.address,
                  }
                : lookedUp;
            }
          }

          let lat = cached?.lat ?? p.lat;
          let lng = cached?.lng ?? p.lng;
          let precision: "exact" | "street" = "exact";

          if (
            lat === undefined ||
            lng === undefined ||
            !Number.isFinite(lat) ||
            !Number.isFinite(lng)
          ) {
            const bias =
              anchorLat !== undefined && anchorLng !== undefined
                ? { lat: anchorLat, lng: anchorLng }
                : undefined;

            const byName = await geocodeViaRegistry(
              registry,
              `${p.name} ${input.city}`,
              region,
              bias
            );
            if (byName && isNearAnchor(byName.lat, byName.lng)) {
              lat = byName.lat;
              lng = byName.lng;
            } else if ((p.address || cached?.address)?.trim()) {
              const rawAddr = (p.address || cached?.address || "").trim();
              const cleanAddr = rawAddr.replace(/[（(][^）)]*[）)]/g, " ").trim();
              const byAddr = await geocodeViaRegistry(
                registry,
                `${input.city} ${cleanAddr}`,
                region,
                bias
              );
              if (byAddr && isNearAnchor(byAddr.lat, byAddr.lng)) {
                lat = byAddr.lat;
                lng = byAddr.lng;
              } else {
                const roadOnly = cleanAddr
                  .replace(/[\d]+[-–—~到至\d]*\s*(?:号|弄|室|层|楼|座|幢|栋|[A-Za-z])?/g, " ")
                  .replace(/[,，、·]/g, " ")
                  .trim()
                  .split(/\s+/)[0];
                if (roadOnly && roadOnly.length >= 2) {
                  const byRoad = await geocodeViaRegistry(
                    registry,
                    `${roadOnly} ${input.city}`,
                    region,
                    bias
                  );
                  if (byRoad && isNearAnchor(byRoad.lat, byRoad.lng)) {
                    lat = byRoad.lat;
                    lng = byRoad.lng;
                    precision = "street";
                  }
                }
              }
            }

            if ((lat === undefined || lng === undefined) && anchorLat !== undefined && anchorLng !== undefined) {
              lat = anchorLat;
              lng = anchorLng;
              precision = "street";
            }
          }

          if (lat === undefined || lng === undefined) return null;

          const dist =
            cached?.distanceMeters ??
            (anchorLat !== undefined && anchorLng !== undefined
              ? Math.round(haversineMeters(anchorLat, anchorLng, lat, lng))
              : undefined);

          const address = cached?.address || p.address;
          const tags = [...(p.tags || [])];
          if (precision === "street" && !tags.includes("街段定位")) {
            tags.push("街段定位");
          }

          const navQ = address
            ? `${p.name} ${address} ${input.city}`.trim()
            : `${p.name} ${lat.toFixed(6)},${lng.toFixed(6)}`;

          return {
            id: cached?.id || makeId(`pin_${idx + 1}`),
            index: idx + 1,
            name: p.name,
            category: p.category || cached?.category || "地点",
            address,
            neighborhood: p.neighborhood || cached?.neighborhood || input.city,
            lat,
            lng,
            distanceMeters: dist,
            rating: cached?.rating ?? p.rating,
            reviewCount: cached?.reviewCount,
            priceLevel: cached?.priceLevel || p.priceLevel,
            openingHours: cached?.openingHours || p.openingHours,
            phone: cached?.phone || p.phone,
            website: cached?.website || p.website,
            editorialSummary: p.highlight || cached?.editorialSummary,
            caveat: p.caveat,
            trustBadges: (p.trustBadges || []).filter(Boolean).slice(0, 2),
            verifyStatus: p.verifyStatus,
            askScript: p.askScript,
            media: cached?.media && cached.media.length > 0 ? cached.media : undefined,
            tags: tags.slice(0, 3),
            appleMapsUrl: `https://maps.apple.com/?q=${encodeURIComponent(
              address ? `${p.name} ${address} ${input.city}`.trim() : p.name
            )}&ll=${lat.toFixed(6)},${lng.toFixed(6)}`,
            googleMapsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
              navQ
            )}`,
          };
        })
      );

      const items = resolved
        .filter((it): it is CanonicalPlace => it !== null)
        .map((it, idx) => ({ ...it, index: idx + 1 }));

      const inferredDisplayMode: "explore" | "narrow" | "action" =
        input.displayMode ||
        (items.length === 1 && items[0].askScript
          ? "action"
          : execCtx.sessionState.turnCount >= 1 && items.length <= 3
          ? "narrow"
          : "explore");

      const providerId = activeGeo?.plugin.manifest.id || "olsa.geo.curated";
      const providerLabel = activeGeo?.plugin.manifest.shortName || "已核验精选";

      const card: POIDeckCard = {
        cardType: "poi_deck",
        id: makeId("deck"),
        title: input.title,
        subtitle: `${items.length} 个候选 · 与正文 1–${items.length} 一一对齐`,
        displayMode: inferredDisplayMode,
        anchor: {
          lat: anchorLat ?? items[0]?.lat ?? 0,
          lng: anchorLng ?? items[0]?.lng ?? 0,
          label: anchorLabel,
        },
        items,
        providerId,
        providerLabel,
        reviewProviderLabel: activeReview?.plugin.manifest.shortName,
      };

      const nextState = recordPresentedPlacesInState(
        execCtx.sessionState,
        input.city,
        items,
        providerLabel
      );
      execCtx.onSessionStateChange(nextState);

      const photoCount = items.filter((it) => (it.media?.length || 0) > 0).length;
      const summaryText =
        items.length > 0
          ? `已生成结构化地点积木卡「${input.title}」（模式：${inferredDisplayMode}，Geo 插件：${providerLabel}，已自动匹配实景图 ${photoCount}/${items.length} 家）：\n` +
            items
              .map(
                (it) =>
                  `${it.index}. ${it.name}${it.address ? `（${it.address}）` : ""}${
                    it.rating ? ` ★${it.rating}` : ""
                  }${it.priceLevel ? ` ${it.priceLevel}` : ""}${
                    it.tags.includes("街段定位")
                      ? " [地图为所在路段近似定位，导航链接含精确门牌]"
                      : ""
                  }`
              )
              .join("\n")
          : "未能为这些地点解析出有效坐标，请提醒用户直接用店名/地址在地图 App 导航。";

      return { text: summaryText, card, pluginId: providerId };
    }

    case "mine_reviews": {
      const input = rawArgs as unknown as MineReviewsInput;
      const region = updateRegionFrom(`${input.city} ${input.placeOrTopic}`);
      if (input.city) telemetry.targetCity = input.city;
      if (!telemetry.archetypes.includes("discover_poi")) {
        telemetry.archetypes.push("discover_poi");
      }

      const candidates = registry.resolveReviews(region);
      if (candidates.length === 0) {
        return { text: "当前未挂载任何可用的口碑检索插件，请先在能力中心开启至少一个口碑插件。" };
      }

      let lastText = "暂未检索到公开口碑讨论。";
      let usedPluginId: string | undefined;

      for (const { plugin, ctx, authState } of candidates) {
        try {
          const out = await plugin.mineReviews(input, ctx);
          usedPluginId = plugin.manifest.id;
          telemetry.invocations.push({
            slot: "reviews",
            pluginId: plugin.manifest.id,
            pluginName: plugin.manifest.name,
            tier: plugin.manifest.tier,
            authState,
            signals: out.signals,
            ok: out.snippets.length > 0,
            degradedReason: out.degradedReason,
          });
          for (const sig of out.signals) telemetry.yieldedSignals.add(sig);
          if (out.snippets.length > 0) {
            return {
              text: `[来源插件：${plugin.manifest.name}]\n${out.summaryText}`,
              pluginId: plugin.manifest.id,
            };
          }
          lastText = out.summaryText;
        } catch (err) {
          telemetry.invocations.push({
            slot: "reviews",
            pluginId: plugin.manifest.id,
            pluginName: plugin.manifest.name,
            tier: plugin.manifest.tier,
            authState,
            signals: [],
            ok: false,
            degradedReason: err instanceof Error ? err.message : "reviews error",
          });
        }
      }
      return { text: lastText, pluginId: usedPluginId };
    }

    case "plan_itinerary": {
      const input = rawArgs as unknown as PlanItineraryInput;
      const region = updateRegionFrom(input.city);
      telemetry.targetCity = input.city;
      if (!telemetry.archetypes.includes("plan_itinerary")) {
        telemetry.archetypes.push("plan_itinerary");
      }

      const candidates = registry.resolveRouting(region);
      if (candidates.length === 0) {
        return { text: "当前未挂载任何可用的空间路线规划插件。" };
      }

      const { plugin, ctx, authState } = candidates[0];
      const out = await plugin.planItinerary(input, ctx, (q, bias) =>
        geocodeViaRegistry(registry, q, region, bias)
      );

      telemetry.invocations.push({
        slot: "routing",
        pluginId: plugin.manifest.id,
        pluginName: plugin.manifest.name,
        tier: plugin.manifest.tier,
        authState,
        signals: out.signals,
        ok: true,
      });
      for (const sig of out.signals) telemetry.yieldedSignals.add(sig);

      // Record itinerary stops into multi-turn SessionState
      const stopCandidates = out.card.days.flatMap((d) =>
        d.stops.map((s) => ({
          name: s.name,
          city: input.city,
          category: s.category || "行程站点",
          note: `Day ${d.dayNumber} · ${s.timeSlot || ""}`.trim(),
          status: "active" as const,
        }))
      );
      execCtx.onSessionStateChange(
        applySessionStatePatch(execCtx.sessionState, {
          targetCity: input.city,
          targetRegion: region,
          upsertCandidates: stopCandidates,
        })
      );

      return { text: out.summaryText, card: out.card, pluginId: plugin.manifest.id };
    }

    case "compare_hotel_prices": {
      const input = rawArgs as unknown as CompareHotelInput;
      const region = updateRegionFrom(`${input.city} ${input.hotelName}`);
      if (input.city) telemetry.targetCity = input.city;
      if (!telemetry.archetypes.includes("compare_hotel")) {
        telemetry.archetypes.push("compare_hotel");
      }

      const candidates = registry.resolveHotelCommerce(region);
      if (candidates.length === 0) {
        return { text: "当前未挂载任何酒店比价插件，请先在能力中心启用酒店比价插件。" };
      }

      let lastSummary = "暂未查到酒店比价结果。";
      let usedPluginId: string | undefined;

      for (const { plugin, ctx } of candidates) {
        try {
          const out = await plugin.compareHotel(input, ctx, (q) =>
            geocodeViaRegistry(registry, q, region)
          );
          usedPluginId = plugin.manifest.id;
          telemetry.invocations.push({
            slot: "commerce.hotel",
            pluginId: plugin.manifest.id,
            pluginName: plugin.manifest.name,
            tier: plugin.manifest.tier,
            authState: out.authState,
            signals: out.signals,
            ok: Boolean(out.card),
            degradedReason: out.degradedReason,
          });
          for (const sig of out.signals) telemetry.yieldedSignals.add(sig);

          // If a live hotel plugin explicitly rejected entity mismatch (no card + mismatch text),
          // return directly so the LLM corrects the hotel name rather than falling back to a wrong card.
          if (out.degradedReason === "entity_mismatch") {
            return { text: out.summaryText, pluginId: plugin.manifest.id };
          }

          if (out.card) {
            execCtx.onSessionStateChange(
              applySessionStatePatch(execCtx.sessionState, {
                targetCity: input.city,
                targetRegion: region,
                upsertCandidates: [
                  {
                    name: out.card.hotel.name,
                    city: input.city,
                    category: "hotel",
                    note: `${out.card.checkIn}→${out.card.checkOut} · ${out.card.authStateLabel}`,
                    status: "active",
                  },
                ],
              })
            );
            return {
              text: out.summaryText,
              card: out.card,
              pluginId: plugin.manifest.id,
            };
          }
          lastSummary = out.summaryText;
        } catch (err) {
          telemetry.invocations.push({
            slot: "commerce.hotel",
            pluginId: plugin.manifest.id,
            pluginName: plugin.manifest.name,
            tier: plugin.manifest.tier,
            authState: "unconfigured",
            signals: [],
            ok: false,
            degradedReason: err instanceof Error ? err.message : "hotel plugin error",
          });
        }
      }

      return { text: lastSummary, pluginId: usedPluginId };
    }

    case "check_reality": {
      const input = rawArgs as unknown as CheckRealityInput;
      const region = updateRegionFrom(input.city);
      if (input.city) telemetry.targetCity = input.city;
      if (!telemetry.archetypes.includes("verify_reality")) {
        telemetry.archetypes.push("verify_reality");
      }

      const candidates = registry.resolveReality(region);
      if (candidates.length === 0) {
        return { text: "当前未挂载实况核验插件。" };
      }

      const { plugin, ctx, authState } = candidates[0];
      const out = await plugin.checkReality(input, ctx, (q) =>
        geocodeViaRegistry(registry, q, region)
      );
      telemetry.invocations.push({
        slot: "reality",
        pluginId: plugin.manifest.id,
        pluginName: plugin.manifest.name,
        tier: plugin.manifest.tier,
        authState,
        signals: out.signals,
        ok: true,
      });
      for (const sig of out.signals) telemetry.yieldedSignals.add(sig);
      return { text: out.summaryText, pluginId: plugin.manifest.id };
    }

    case "update_user_memory": {
      const section = String(rawArgs.section || "通用偏好");
      const note = String(rawArgs.note || "").trim();
      if (!note) return { text: "忽略空记忆更新。" };

      const contextPlugins = registry.resolveContextPlugins();
      const writer = contextPlugins.find((c) => typeof c.plugin.appendMemory === "function");
      if (!writer || !writer.plugin.appendMemory) {
        return { text: "当前未启用可写入的本地记忆插件。" };
      }
      const summary = writer.plugin.appendMemory(section, note, writer.ctx);
      return {
        text: summary,
        pluginId: writer.plugin.manifest.id,
        card: {
          cardType: "memory_updated",
          id: makeId("mem"),
          section,
          summary: note,
        },
      };
    }

    case "present_offers": {
      const input = rawArgs as unknown as {
        kind: OfferKind;
        title: string;
        subtitle?: string;
        sourceLabel: string;
        priceDisclaimer?: string;
        items: Array<{
          provider: string;
          title: string;
          subtitle?: string;
          priceAmount?: number;
          currency?: string;
          priceFormatted: string;
          priceScope?: OfferPriceScope;
          isDirect?: boolean;
          recommended?: boolean;
          fulfillmentBadges?: string[];
          verdict?: string;
          caveat?: string;
          bookingUrl?: string;
        }>;
      };

      const validKind: OfferKind = [
        "flight",
        "hotel",
        "train",
        "car_rental",
        "dining_deal",
        "general",
      ].includes(input.kind)
        ? input.kind
        : "general";

      const isSafeBookingUrl = (u?: string): string | undefined => {
        if (!u || typeof u !== "string") return undefined;
        const trimmed = u.trim();
        return /^https?:\/\//i.test(trimmed) ? trimmed : undefined;
      };

      const items: CanonicalOffer[] = (input.items || [])
        .slice(0, 8)
        .filter((it) => it && it.provider && it.title && it.priceFormatted)
        .map((it, idx) => {
          const validScope: OfferPriceScope = [
            "live_verified",
            "guest_public",
            "member_logged_in",
            "cached_reference",
          ].includes(it.priceScope || "")
            ? (it.priceScope as OfferPriceScope)
            : "cached_reference";

          const parsedNum =
            typeof it.priceAmount === "number" && Number.isFinite(it.priceAmount)
              ? it.priceAmount
              : (() => {
                  const m = String(it.priceFormatted)
                    .replace(/,/g, "")
                    .match(/(\d+(?:\.\d+)?)/);
                  return m ? parseFloat(m[1]) : undefined;
                })();

          return {
            id: makeId(`offer_${idx + 1}`),
            index: idx + 1,
            kind: validKind,
            provider: String(it.provider).trim(),
            title: String(it.title).trim(),
            subtitle: it.subtitle?.trim() || undefined,
            priceAmount: parsedNum,
            currency: it.currency?.trim() || undefined,
            priceFormatted: String(it.priceFormatted).trim(),
            priceScope: validScope,
            isDirect: typeof it.isDirect === "boolean" ? it.isDirect : undefined,
            recommended: Boolean(it.recommended),
            fulfillmentBadges: (it.fulfillmentBadges || [])
              .map((b) => String(b).trim())
              .filter(Boolean)
              .slice(0, 4),
            verdict: it.verdict?.trim() || undefined,
            caveat: it.caveat?.trim() || undefined,
            bookingUrl: isSafeBookingUrl(it.bookingUrl),
          };
        });

      const card: OfferDeckCard = {
        cardType: "offer_deck",
        id: makeId("offer_deck"),
        kind: validKind,
        title: String(input.title || "交易报价对比").trim(),
        subtitle: input.subtitle?.trim() || undefined,
        priceDisclaimer:
          input.priceDisclaimer?.trim() ||
          "价格为实时/参考报价，最终含税价与退改规则以预订页为准",
        sourceLabel: String(input.sourceLabel || "外部扩展").trim(),
        items,
      };

      const summaryText =
        items.length > 0
          ? `已生成结构化交易报价卡「${card.title}」（类型：${card.kind}，来源：${card.sourceLabel}，共 ${items.length} 条报价）：\n` +
            items
              .map(
                (it) =>
                  `${it.index}. ${it.provider} · ${it.title} · ${it.priceFormatted}${
                    it.recommended ? " [首选]" : ""
                  }`
              )
              .join("\n")
          : "未能解析有效报价条目。";

      return { text: summaryText, card, pluginId: "olsa.primitive.offer" };
    }

    case "update_session_state": {
      const patch = rawArgs as unknown as SessionStatePatch;
      const next = applySessionStatePatch(execCtx.sessionState, {
        ...patch,
        targetRegion: patch.targetCity
          ? detectRegion(patch.targetCity, anchor)
          : undefined,
      });
      execCtx.onSessionStateChange(next);
      return {
        text: `已同步多轮会话账本：当前活跃约束 ${next.activeConstraints.length} 条，在池候选 ${
          next.candidatePool.filter((c) => c.status === "active").length
        } 个，已淘汰 ${
          next.candidatePool.filter((c) => c.status === "eliminated").length
        } 个。`,
      };
    }

    default:
      return { text: `未知核心工具: ${name}` };
  }
}
