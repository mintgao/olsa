"use client";

import type { POIDeckCard } from "@olsa/core";
import POIDecisionDeck from "@/components/cards/POIDecisionDeck";
import type { SurfacePlugin } from "./types";

export interface PlaceCardPluginProps {
  card: POIDeckCard;
}

export const placeCardMediaRightPlugin: SurfacePlugin<PlaceCardPluginProps> = {
  manifest: {
    id: "surface.card.place.media-right",
    slot: "ui.card.place",
    name: "B 版 · 整行横滑画廊（左信息 + 右实景）",
    shortName: "B 版整行横滑",
    version: "0.2.0",
    badge: "默认",
    description: "左侧结构化信息与右侧实景图同轨，可整行左滑进入通栏多图浏览（支持触控板/拖拽/一键滑回），无图自动通栏拉满。",
  },
  render: ({ card }) => <POIDecisionDeck card={card} layout="media_right" />,
};

export const placeCardMediaLeftPlugin: SurfacePlugin<PlaceCardPluginProps> = {
  manifest: {
    id: "surface.card.place.media-left",
    slot: "ui.card.place",
    name: "A 版 · 左视觉封面 + 右信息（木桶同构）",
    shortName: "A 版左图右文",
    version: "0.1.0",
    description: "左侧固定尺寸实景封面（无图自动降级品类专属视觉徽章，严禁刀叉错配），右侧结构化信息对齐。",
  },
  render: ({ card }) => <POIDecisionDeck card={card} layout="media_left" />,
};

export const placeCardCompactPlugin: SurfacePlugin<PlaceCardPluginProps> = {
  manifest: {
    id: "surface.card.place.compact",
    slot: "ui.card.place",
    name: "极简无图轻条",
    shortName: "极简轻条",
    version: "0.1.0",
    description: "不渲染实景图区，最高密度纵向呈现评分、卖点、槽点、营业时间与直达入口，适合快速扫读对比。",
  },
  render: ({ card }) => <POIDecisionDeck card={card} layout="compact" />,
};
