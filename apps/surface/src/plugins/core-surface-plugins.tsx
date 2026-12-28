"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp, Layers, LocateFixed, MapPin } from "lucide-react";
import type {
  CapabilityUpgradeCard,
  HotelAccCard,
  LocationAnchor,
  PluginStatusView,
  SessionState,
  SpatialItineraryCard,
} from "@olsa/core";
import CapabilityUpgradeCardView from "@/components/cards/CapabilityUpgradeCard";
import HotelAccCardView from "@/components/cards/HotelAccCard";
import SpatialItineraryCardView from "@/components/cards/SpatialItineraryCard";
import type { SurfacePlugin } from "./types";

export interface HotelCardPluginProps {
  card: HotelAccCard;
  onRecompare?: (params: {
    hotelName: string;
    city: string;
    checkIn: string;
    checkOut: string;
    adults: number;
  }) => void;
}

export interface ItineraryCardPluginProps {
  card: SpatialItineraryCard;
}

export interface SessionLedgerPluginProps {
  sessionState: SessionState;
}

export interface LocationAnchorPluginProps {
  anchor: LocationAnchor | null;
  gpsEnabled: boolean;
  manualEnabled: boolean;
  onToggleEditor: () => void;
}

export interface CapabilityRadarPluginProps {
  card: CapabilityUpgradeCard;
  plugins: PluginStatusView[];
  sourcePrompt?: string;
  onConfigurePlugin: (pluginId: string) => void;
  onOpenWishlist: () => void;
  onRerunWithNewCapability?: (prompt: string) => void;
  onDismissGap: (gapId: string) => void;
}

export const hotelAccCardPlugin: SurfacePlugin<HotelCardPluginProps> = {
  manifest: {
    id: "surface.card.hotel.acc",
    slot: "ui.card.hotel",
    name: "四层同条件酒店比价卡",
    shortName: "酒店比价卡",
    version: "0.1.0",
    badge: "默认",
    description: "分层展示实体锚点、可退/预付分组、最低可退标记、公开游客价/登录态徽章与本机 Chrome 唤起。",
  },
  render: ({ card, onRecompare }) => (
    <HotelAccCardView card={card} onRecompare={onRecompare} />
  ),
};

export const spatialItineraryCardPlugin: SurfacePlugin<ItineraryCardPluginProps> = {
  manifest: {
    id: "surface.card.itinerary.spatial",
    slot: "ui.card.itinerary",
    name: "防折返空间路线与天气卡",
    shortName: "空间行程卡",
    version: "0.1.0",
    badge: "默认",
    description: "按天展示 OSRM 真实折线、步行/驾车耗时、7 天天气与一键导入 Google/Apple 地图路线。",
  },
  render: ({ card }) => <SpatialItineraryCardView card={card} />,
};

function SessionLedgerStrip({ sessionState }: SessionLedgerPluginProps) {
  const [expanded, setExpanded] = useState(false);
  const activeCandidates = sessionState.candidatePool.filter(
    (c) => c.status === "active"
  );
  const eliminatedCandidates = sessionState.candidatePool.filter(
    (c) => c.status === "eliminated"
  );
  const hasAnything =
    sessionState.activeConstraints.length > 0 ||
    activeCandidates.length > 0 ||
    eliminatedCandidates.length > 0;

  if (!hasAnything) return null;

  return (
    <div className="mt-2 rounded-xl border border-zinc-800 bg-[#111114] px-2.5 py-1.5">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center justify-between gap-2 text-[10.5px] text-zinc-300"
      >
        <span className="flex items-center gap-1.5 truncate">
          <Layers className="h-3 w-3 shrink-0 text-[#FF4D2A]" />
          多轮状态账本（P4）：{sessionState.targetCity || "当前对话"} ·{" "}
          {sessionState.activeConstraints.length} 条约束 ·{" "}
          {activeCandidates.length} 个在池候选
          {eliminatedCandidates.length > 0
            ? ` · ${eliminatedCandidates.length} 个已淘汰`
            : ""}
        </span>
        {expanded ? (
          <ChevronUp className="h-3 w-3 shrink-0" />
        ) : (
          <ChevronDown className="h-3 w-3 shrink-0" />
        )}
      </button>

      {expanded && (
        <div className="mt-2 space-y-1.5 border-t border-violet-400/15 pt-2 text-[10.5px] text-zinc-300">
          {sessionState.activeConstraints.length > 0 && (
            <div>
              <span className="text-violet-300">已叠加约束：</span>
              {sessionState.activeConstraints.join(" · ")}
            </div>
          )}
          {activeCandidates.length > 0 && (
            <div>
              <span className="text-emerald-300">在池候选：</span>
              {activeCandidates.map((c) => c.name).join("、")}
            </div>
          )}
          {eliminatedCandidates.length > 0 && (
            <div>
              <span className="text-zinc-400">已淘汰（防回潮）：</span>
              {eliminatedCandidates
                .map((c) => `${c.name}${c.reason ? `(${c.reason})` : ""}`)
                .join("、")}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export const locationBarPlugin: SurfacePlugin<LocationAnchorPluginProps> = {
  manifest: {
    id: "surface.chrome.location.bar",
    slot: "ui.chrome.location",
    name: "端侧位置锚点条（GPS / 手动商圈）",
    shortName: "位置锚点条",
    version: "0.2.0",
    badge: "默认",
    description:
      "对应 State.LocationAnchor 槽位，自动响应「端侧实时 GPS」与「手动商圈」插件的开关与精度口径。",
  },
  render: ({ anchor, gpsEnabled, manualEnabled, onToggleEditor }) => {
    if (!gpsEnabled && !manualEnabled) return null;
    const isLiveGps = anchor?.source === "gps";
    return (
      <button
        type="button"
        onClick={onToggleEditor}
        className="inline-flex max-w-[56%] items-center gap-1.5 rounded-full border border-zinc-800 bg-zinc-900/90 px-2.5 py-1 text-[11px] text-zinc-300 hover:border-zinc-600"
      >
        {isLiveGps ? (
          <LocateFixed className="h-3 w-3 shrink-0 text-[#FF4D2A]" />
        ) : (
          <MapPin className="h-3 w-3 shrink-0 text-zinc-400" />
        )}
        <span className="truncate">
          {anchor
            ? anchor.label
            : gpsEnabled
            ? "设置当前位置（支持 GPS）"
            : "设置城市/商圈（GPS 已关）"}
        </span>
        {anchor && (
          <span
            className={`shrink-0 rounded px-1 py-0.5 font-mono text-[9px] font-semibold ${
              isLiveGps
                ? "bg-[#FF4D2A]/15 text-[#FF866B]"
                : "bg-zinc-800 text-zinc-300"
            }`}
          >
            {isLiveGps ? "GPS" : "手动"}
          </span>
        )}
      </button>
    );
  },
};

export const sessionLedgerPlugin: SurfacePlugin<SessionLedgerPluginProps> = {
  manifest: {
    id: "surface.chrome.session-ledger",
    slot: "ui.chrome.session_ledger",
    name: "多轮状态账本条（P4）",
    shortName: "多轮账本条",
    version: "0.1.0",
    badge: "默认",
    description: "在顶部透明展示当前累积约束、在池候选与已淘汰列表；关闭后内核仍继续维护状态，仅界面隐藏。",
  },
  render: (props) => <SessionLedgerStrip {...props} />,
};

export const capabilityRadarCardPlugin: SurfacePlugin<CapabilityRadarPluginProps> = {
  manifest: {
    id: "surface.chrome.capability-radar",
    slot: "ui.chrome.capability_radar",
    name: "OLSA 能力自省建议卡",
    shortName: "能力自省卡",
    version: "0.1.0",
    badge: "默认",
    description: "回答完成后在底部克制展示语义复盘出的能力缺口与一键接入/原地重跑入口。",
  },
  render: (props) => <CapabilityUpgradeCardView {...props} />,
};
