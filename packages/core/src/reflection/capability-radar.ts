import { KNOWN_CAPABILITY_CATALOG, type KnownCapabilityEntry } from "../catalog/known-catalog";
import { getPillarById } from "../constitution/pillars";
import type { OlsaPlugin } from "../plugin/types";
import type { PluginRegistry } from "../registry/plugin-registry";
import type {
  CapabilitySlot,
  CapabilityUpgradeCard,
  CapabilityUpgradeSuggestion,
  IdealPillarId,
  RegionTag,
} from "../schema/domain";
import type { TurnTelemetry } from "../schema/telemetry";

function makeSuggestionFromPlugin(params: {
  gapId: string;
  plugin: OlsaPlugin;
  pillarId: IdealPillarId;
  gapSummary: string;
}): CapabilityUpgradeSuggestion {
  const pillar = getPillarById(params.pillarId);
  return {
    gapId: params.gapId,
    slot: params.plugin.manifest.slot,
    pillarId: params.pillarId,
    pillarLabel: `${pillar.code} · ${pillar.shortLabel}`,
    gapSummary: params.gapSummary,
    upgradeBenefit: params.plugin.manifest.upgradePitch,
    targetPluginId: params.plugin.manifest.id,
    targetPluginName: params.plugin.manifest.name,
    installKind: "builtin_configure",
    canRerunInPlace: true,
  };
}

function makeSuggestionFromCatalog(
  gapId: string,
  entry: KnownCapabilityEntry,
  customGapSummary?: string
): CapabilityUpgradeSuggestion {
  const pillar = getPillarById(entry.pillarId);
  return {
    gapId,
    slot: entry.slot,
    pillarId: entry.pillarId,
    pillarLabel: `${pillar.code} · ${pillar.shortLabel}`,
    gapSummary: customGapSummary || entry.gapTemplate,
    upgradeBenefit: entry.benefitTemplate,
    targetPluginId: entry.pluginId,
    targetPluginName: entry.name,
    installKind: entry.installKind,
    canRerunInPlace: entry.installKind === "builtin_configure",
  };
}

function findBestUnreadyPlugin(
  registry: PluginRegistry,
  slot: CapabilitySlot,
  region: RegionTag,
  requiredSignal?: string
): OlsaPlugin | undefined {
  const candidates = registry.getAllPlugins().filter((p) => {
    if (p.manifest.slot !== slot) return false;
    if (p.manifest.tier === "fallback") return false;
    if (registry.isPluginActive(p.manifest.id)) return false;
    if (requiredSignal && !p.manifest.providesSignals.includes(requiredSignal)) {
      return false;
    }
    const matchesRegion =
      p.manifest.regions.includes(region) ||
      (region !== "CN" && p.manifest.regions.includes("GLOBAL")) ||
      (slot !== "geo" && p.manifest.regions.includes("GLOBAL"));
    return matchesRegion;
  });

  // Prefer exact regional match (e.g. JP Tabelog over generic GLOBAL Google) then higher priority
  return candidates.sort((a, b) => {
    const aExact = a.manifest.regions.includes(region) && region !== "GLOBAL" ? 1 : 0;
    const bExact = b.manifest.regions.includes(region) && region !== "GLOBAL" ? 1 : 0;
    if (aExact !== bExact) return bExact - aExact;
    return (b.manifest.priority ?? 0) - (a.manifest.priority ?? 0);
  })[0];
}

function findCatalogFallback(
  slot: CapabilitySlot,
  region: RegionTag,
  requiredSignal?: string
): KnownCapabilityEntry | undefined {
  return KNOWN_CAPABILITY_CATALOG.find((e) => {
    if (e.slot !== slot) return false;
    if (requiredSignal && !e.solvesSignals.includes(requiredSignal)) return false;
    return (
      e.regions.includes(region) ||
      (region !== "CN" && e.regions.includes("GLOBAL")) ||
      (slot !== "geo" && e.regions.includes("GLOBAL"))
    );
  });
}

/**
 * Pillar-Mapped Capability Radar (100% open to community plugins!).
 * 1) Dynamically discovers unconfigured enhanced/personal_auth plugins registered in PluginRegistry
 *    matching the exact degraded (slot, region), so third-party plugins automatically participate.
 * 2) Falls back to KnownCapabilityCatalog for ecosystem/community roadmap capabilities.
 * 3) Respects C-end anti-annoyance guardrails: silent when ideal, respects dismissals, max 2 items.
 */
export function evaluateCapabilityRadar(params: {
  telemetry: TurnTelemetry;
  registry: PluginRegistry;
  dismissedGapIds?: string[];
}): CapabilityUpgradeCard | null {
  const { telemetry, registry } = params;
  const dismissed = new Set(params.dismissedGapIds || []);
  const suggestions: CapabilityUpgradeSuggestion[] = [];
  const seenTargets = new Set<string>();

  const addPluginSuggestion = (
    gapId: string,
    plugin: OlsaPlugin | undefined,
    pillarId: IdealPillarId,
    gapSummary: string
  ): boolean => {
    if (!plugin || suggestions.length >= 2) return false;
    if (dismissed.has(gapId) || seenTargets.has(plugin.manifest.id)) return false;
    seenTargets.add(plugin.manifest.id);
    suggestions.push(makeSuggestionFromPlugin({ gapId, plugin, pillarId, gapSummary }));
    return true;
  };

  const addCatalogSuggestion = (
    gapId: string,
    entry: KnownCapabilityEntry | undefined,
    customGapSummary?: string
  ): boolean => {
    if (!entry || suggestions.length >= 2) return false;
    if (dismissed.has(gapId) || seenTargets.has(entry.pluginId)) return false;
    if (entry.installKind === "builtin_configure" && registry.isPluginActive(entry.pluginId)) {
      return false;
    }
    seenTargets.add(entry.pluginId);
    suggestions.push(makeSuggestionFromCatalog(gapId, entry, customGapSummary));
    return true;
  };

  const region: RegionTag = telemetry.targetRegion;
  const archetypes = new Set(telemetry.archetypes);

  // 1. Geo / POI quality gap -> Pillar 1 (Truth & Supply Integrity)
  const geoInvocations = telemetry.invocations.filter((i) => i.slot === "geo");
  if (geoInvocations.length > 0 && geoInvocations.every((i) => i.tier === "fallback")) {
    const gapId = `gap.geo.${region.toLowerCase()}_fallback`;
    const gapSummary =
      region === "CN"
        ? `本轮在${telemetry.targetCity || "国内"}找店仅用到了免 Key 开源地图，缺少实时在营状态、本地评分与人均参考。`
        : `本轮在${telemetry.targetCity || "海外"}找店仅用到了免 Key 开源地图，缺少实时开关门时间与评分样本量。`;
    const registered = findBestUnreadyPlugin(registry, "geo", region);
    if (!addPluginSuggestion(gapId, registered, "pillar_1_truth", gapSummary)) {
      addCatalogSuggestion(gapId, findCatalogFallback("geo", region), gapSummary);
    }
  }

  // 2. Hotel Commerce live-rate / member-session gap -> Pillar 3 / Pillar 1
  const hotelInvocations = telemetry.invocations.filter((i) => i.slot === "commerce.hotel");
  if (hotelInvocations.length > 0) {
    const gotLivePrice = hotelInvocations.some((i) => i.signals.includes("live_hotel_rates"));
    const gotMemberRate = hotelInvocations.some((i) => i.authState === "logged_in_session");

    if (!gotLivePrice) {
      const gapId = "gap.hotel.no_live_rates";
      const gapSummary = "本轮酒店比价仅生成了带日期直达链接，未能同屏拉出各渠道含税实时总价与最低可退对比。";
      const registered = findBestUnreadyPlugin(registry, "commerce.hotel", region, "live_hotel_rates");
      if (!addPluginSuggestion(gapId, registered, "pillar_3_action", gapSummary)) {
        addCatalogSuggestion(gapId, findCatalogFallback("commerce.hotel", region, "live_hotel_rates"), gapSummary);
      }
    } else if (!gotMemberRate) {
      const gapId = "gap.hotel.guest_only_rate";
      const gapSummary = "本轮酒店比价已拿到实时含税总价，但全部为「公开游客价」，尚未接入你的酒店常旅客/OTA 登录态会员价。";
      const registeredMember = findBestUnreadyPlugin(registry, "commerce.hotel", region, "member_logged_in_price");
      if (!addPluginSuggestion(gapId, registeredMember, "pillar_1_truth", gapSummary)) {
        addCatalogSuggestion(
          gapId,
          findCatalogFallback("commerce.hotel", region, "member_logged_in_price"),
          gapSummary
        );
      }
    }
  }

  // 3. Reviews depth gap -> Pillar 2 (Decision Delta)
  const reviewInvocations = telemetry.invocations.filter((i) => i.slot === "reviews");
  if (reviewInvocations.length > 0 && reviewInvocations.every((i) => i.tier === "fallback")) {
    const gapId = "gap.reviews.fallback_only";
    const gapSummary = "本轮口碑挖掘只跑在轻量公开索引上，近几个月的新店真实正反评价与排队避雷信号较薄。";
    const registered = findBestUnreadyPlugin(registry, "reviews", region);
    if (!addPluginSuggestion(gapId, registered, "pillar_2_decision", gapSummary)) {
      addCatalogSuggestion(gapId, findCatalogFallback("reviews", region), gapSummary);
    }
  }

  // 4. Personal Social Taste gap -> Pillar 2 (Decision Delta)
  const isExploratory = archetypes.has("discover_poi") || archetypes.has("plan_itinerary");
  const hasSocialTaste = telemetry.activeContextSignals.includes("social_taste_history");
  if (isExploratory && !hasSocialTaste && suggestions.length < 2) {
    const gapId = "gap.context.no_social_taste";
    const gapSummary = "我还不太了解你平时的审美和探店收藏习惯，本次只能按通用大众标准做取舍排序。";
    const registered = findBestUnreadyPlugin(registry, "context", region, "social_taste_history");
    if (!addPluginSuggestion(gapId, registered, "pillar_2_decision", gapSummary)) {
      addCatalogSuggestion(gapId, findCatalogFallback("context", region, "social_taste_history"), gapSummary);
    }
  }

  if (suggestions.length === 0) return null;

  return {
    cardType: "capability_upgrade",
    id: `radar_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    region,
    mode: "deterministic_rule",
    suggestions,
  };
}
