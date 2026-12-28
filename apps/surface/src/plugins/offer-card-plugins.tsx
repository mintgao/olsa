"use client";

import type { OfferDeckCard } from "@olsa/core";
import OfferDeckCardView from "@/components/cards/OfferDeckCard";
import type { SurfacePlugin } from "./types";

export interface OfferCardPluginProps {
  card: OfferDeckCard;
}

export const offerCardComparisonPlugin: SurfacePlugin<OfferCardPluginProps> = {
  manifest: {
    id: "surface.card.offer.comparison",
    slot: "ui.card.offer",
    name: "交互式报价对比卡（机票 / 火车 / 交易）",
    shortName: "交互对比卡",
    version: "0.2.0",
    badge: "默认",
    description:
      "对应 OLSA Offer 原语：支持前端价格排序、直飞过滤、行情口径诚实标注（参考价/游客价/会员价）与一键直达预订。",
  },
  render: ({ card }) => <OfferDeckCardView card={card} layout="comparison" />,
};

export const offerCardCompactPlugin: SurfacePlugin<OfferCardPluginProps> = {
  manifest: {
    id: "surface.card.offer.compact",
    slot: "ui.card.offer",
    name: "极简报价轻条",
    shortName: "极简报价条",
    version: "0.2.0",
    description:
      "单行高密度呈现航司/商户、行程标题、价格与直达按钮，适合横向扫读大量报价。",
  },
  render: ({ card }) => <OfferDeckCardView card={card} layout="compact" />,
};
