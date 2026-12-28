import type { SurfaceSlotPreference } from "@olsa/core";
import {
  capabilityRadarCardPlugin,
  hotelAccCardPlugin,
  locationBarPlugin,
  sessionLedgerPlugin,
  spatialItineraryCardPlugin,
} from "./core-surface-plugins";
import {
  offerCardCompactPlugin,
  offerCardComparisonPlugin,
} from "./offer-card-plugins";
import {
  placeCardCompactPlugin,
  placeCardMediaLeftPlugin,
  placeCardMediaRightPlugin,
} from "./place-card-plugins";
import {
  collapsibleToolTracePlugin,
  expandedToolTracePlugin,
} from "./tool-trace-plugins";
import type { SurfacePlugin, SurfaceSlotDefinition, SurfaceSlotId } from "./types";

export const SURFACE_SLOT_DEFINITIONS: SurfaceSlotDefinition[] = [
  {
    slot: "ui.card.place",
    primitive: "Place",
    title: "1 · 地点结构化卡片（Place 原语）",
    description:
      "热切换不同地点积木版式（整行横滑画廊 B 版 / 左图右文 A 版 / 极简轻条），支持不重跑大模型实时变形。",
    defaultEnabled: true,
    defaultPluginId: "surface.card.place.media-right",
  },
  {
    slot: "ui.card.offer",
    primitive: "Offer",
    title: "2 · 通用交易报价卡片（Offer 原语）",
    description:
      "承接机票、火车、租车、餐饮团购与零适配外部 MCP 的交易报价（支持价格排序、直飞过滤与一口价/参考价口径标注）。",
    defaultEnabled: true,
    defaultPluginId: "surface.card.offer.comparison",
  },
  {
    slot: "ui.card.hotel",
    primitive: "Offer",
    title: "3 · 酒店四层比价卡片（Hotel Offer）",
    description: "控制酒店四层同条件比价卡（官网权益 / 最低可退 / 游客价与会员价口径）。",
    defaultEnabled: true,
    defaultPluginId: "surface.card.hotel.acc",
  },
  {
    slot: "ui.card.itinerary",
    primitive: "Route",
    title: "4 · 空间行程路线卡（Route 原语）",
    description: "控制 OSRM 矢量地图折线、步行/驾车耗时、7 天天气与多日防折返时间轴卡片。",
    defaultEnabled: true,
    defaultPluginId: "surface.card.itinerary.spatial",
  },
  {
    slot: "ui.chrome.location",
    primitive: "State",
    title: "5 · 端侧位置锚点条（State · Anchor）",
    description: "顶部 GPS / 手动商圈锚定交互条，自动联动「端侧实时 GPS」插件开关。",
    defaultEnabled: true,
    defaultPluginId: "surface.chrome.location.bar",
  },
  {
    slot: "ui.chrome.session_ledger",
    primitive: "State",
    title: "6 · 多轮状态账本条（State · P4）",
    description: "顶部可展开的 P4 多轮约束与候选池透明条；关闭仅隐藏 UI，不影响内核记忆。",
    defaultEnabled: true,
    defaultPluginId: "surface.chrome.session-ledger",
  },
  {
    slot: "ui.tool_trace",
    primitive: "Meta",
    title: "7 · 工具执行轨迹（Process Trace）",
    description: "控制检索/外部 MCP 核验过程在对话中的展现形态，或直接关闭享受零干扰对话。",
    defaultEnabled: true,
    defaultPluginId: "surface.trace.collapsible",
  },
  {
    slot: "ui.chrome.capability_radar",
    primitive: "Gap",
    title: "8 · 能力自省建议卡（Gap 原语）",
    description: "控制回答底部的语义复盘建议卡是否显示。",
    defaultEnabled: true,
    defaultPluginId: "surface.chrome.capability-radar",
  },
];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const BUILTIN_SURFACE_PLUGINS: SurfacePlugin<any>[] = [
  placeCardMediaRightPlugin,
  placeCardMediaLeftPlugin,
  placeCardCompactPlugin,
  offerCardComparisonPlugin,
  offerCardCompactPlugin,
  hotelAccCardPlugin,
  spatialItineraryCardPlugin,
  locationBarPlugin,
  sessionLedgerPlugin,
  collapsibleToolTracePlugin,
  expandedToolTracePlugin,
  capabilityRadarCardPlugin,
];

export function getEffectiveSurfacePrefs(
  saved?: Record<string, SurfaceSlotPreference>
): Record<SurfaceSlotId, SurfaceSlotPreference> {
  const result = {} as Record<SurfaceSlotId, SurfaceSlotPreference>;
  for (const def of SURFACE_SLOT_DEFINITIONS) {
    const u = saved?.[def.slot];
    const validPlugin = BUILTIN_SURFACE_PLUGINS.some(
      (p) => p.manifest.slot === def.slot && p.manifest.id === u?.activePluginId
    );
    result[def.slot] = {
      enabled: u?.enabled ?? def.defaultEnabled,
      activePluginId: validPlugin && u?.activePluginId ? u.activePluginId : def.defaultPluginId,
    };
  }
  return result;
}

export function resolveSurfacePlugin<TProps>(
  slot: SurfaceSlotId,
  prefs?: Record<string, SurfaceSlotPreference>
): SurfacePlugin<TProps> | null {
  const effective = getEffectiveSurfacePrefs(prefs)[slot];
  if (!effective.enabled) return null;
  const match = BUILTIN_SURFACE_PLUGINS.find(
    (p) => p.manifest.slot === slot && p.manifest.id === effective.activePluginId
  );
  return (match as SurfacePlugin<TProps> | undefined) || null;
}

export function getPluginsForSurfaceSlot(slot: SurfaceSlotId) {
  return BUILTIN_SURFACE_PLUGINS.filter((p) => p.manifest.slot === slot);
}
