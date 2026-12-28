"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDownUp,
  BedDouble,
  Car,
  ExternalLink,
  Plane,
  ShieldCheck,
  Sparkles,
  Tag,
  TrainFront,
  Utensils,
} from "lucide-react";
import type { OfferDeckCard, OfferKind, OfferPriceScope } from "@olsa/core";

export type OfferCardLayoutVariant = "comparison" | "compact";

function kindMeta(kind: OfferKind) {
  switch (kind) {
    case "flight":
      return { label: "机票报价", icon: Plane, accent: "text-sky-300" };
    case "train":
      return { label: "铁路车次", icon: TrainFront, accent: "text-emerald-300" };
    case "car_rental":
      return { label: "租车报价", icon: Car, accent: "text-amber-300" };
    case "hotel":
      return { label: "住宿报价", icon: BedDouble, accent: "text-violet-300" };
    case "dining_deal":
      return { label: "餐饮权益", icon: Utensils, accent: "text-rose-300" };
    default:
      return { label: "交易报价", icon: Tag, accent: "text-amber-300" };
  }
}

function priceScopeBadge(scope: OfferPriceScope) {
  switch (scope) {
    case "member_logged_in":
      return {
        text: "会员登录价",
        cls: "border-emerald-500/35 bg-emerald-500/10 text-emerald-300",
      };
    case "live_verified":
      return {
        text: "实时核验价",
        cls: "border-zinc-700 bg-zinc-900 text-zinc-200",
      };
    case "guest_public":
      return {
        text: "公开游客价",
        cls: "border-zinc-700/80 bg-zinc-900 text-zinc-300",
      };
    default:
      return {
        text: "参考价",
        cls: "border-zinc-800 bg-zinc-950 text-zinc-400",
      };
  }
}

export default function OfferDeckCardView({
  card,
  layout = "comparison",
}: {
  card: OfferDeckCard;
  layout?: OfferCardLayoutVariant;
}) {
  const [sortBy, setSortBy] = useState<"recommended" | "price_asc">("recommended");
  const [directOnly, setDirectOnly] = useState(false);

  const km = kindMeta(card.kind);
  const KindIcon = km.icon;

  const hasDirectMix = useMemo(() => {
    const hasTrue = card.items.some((i) => i.isDirect === true);
    const hasFalse = card.items.some((i) => i.isDirect === false);
    return hasTrue && hasFalse;
  }, [card.items]);

  const hasNumericPrices = useMemo(
    () => card.items.filter((i) => i.priceAmount !== undefined).length >= 2,
    [card.items]
  );

  const visibleItems = useMemo(() => {
    const list = directOnly
      ? card.items.filter((i) => i.isDirect !== false)
      : [...card.items];
    if (sortBy === "price_asc") {
      list.sort(
        (a, b) =>
          (a.priceAmount ?? Number.POSITIVE_INFINITY) -
          (b.priceAmount ?? Number.POSITIVE_INFINITY)
      );
    }
    return list;
  }, [card.items, directOnly, sortBy]);

  return (
    <div className="my-2.5 overflow-hidden rounded-2xl border border-zinc-800 bg-[#111114] shadow-xl">
      {/* Header */}
      <div className="border-b border-zinc-800/80 px-3.5 py-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
              <span className="inline-flex items-center gap-1 rounded-md border border-zinc-700/90 bg-zinc-900 px-1.5 py-0.5 font-medium text-zinc-200">
                <KindIcon className="h-3 w-3 text-[#FF4D2A]" />
                {km.label} · Offer
              </span>
              <span className="truncate font-mono text-[10px] text-zinc-500">
                {card.sourceLabel}
              </span>
            </div>
            <h3 className="mt-1 truncate text-[15px] font-semibold tracking-tight text-zinc-50">
              {card.title}
            </h3>
            {card.subtitle && (
              <p className="mt-0.5 text-[11px] text-zinc-400">{card.subtitle}</p>
            )}
          </div>
        </div>

        {/* Interactive Client-Side Controls */}
        {(hasNumericPrices || hasDirectMix) && (
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            {hasNumericPrices && (
              <button
                type="button"
                onClick={() =>
                  setSortBy((s) => (s === "recommended" ? "price_asc" : "recommended"))
                }
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[10.5px] font-medium transition-colors ${
                  sortBy === "price_asc"
                    ? "border-[#FF4D2A]/60 bg-[#FF4D2A]/15 text-[#FF866B]"
                    : "border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-600"
                }`}
              >
                <ArrowDownUp className="h-3 w-3" />
                {sortBy === "price_asc" ? "按价格从低到高" : "按推荐排序"}
              </button>
            )}
            {hasDirectMix && (
              <button
                type="button"
                onClick={() => setDirectOnly((v) => !v)}
                className={`rounded-full border px-2.5 py-1 text-[10.5px] font-medium transition-colors ${
                  directOnly
                    ? "border-[#FAFAFA]/40 bg-[#FAFAFA] text-[#09090B]"
                    : "border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-600"
                }`}
              >
                {directOnly ? "✓ 仅看直飞/直达" : "仅看直飞/直达"}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Offer Rows */}
      <div className="divide-y divide-zinc-800/70">
        {visibleItems.map((item) => {
          const scope = priceScopeBadge(item.priceScope);

          if (layout === "compact") {
            return (
              <div
                key={item.id}
                className={`flex items-center justify-between gap-3 px-3.5 py-2.5 ${
                  item.recommended ? "bg-white/[0.025]" : ""
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-[11px] font-bold text-[#FF4D2A]">
                      #{item.index}
                    </span>
                    <span className="truncate text-[12.5px] font-semibold text-zinc-100">
                      {item.provider}
                    </span>
                    {item.recommended && (
                      <span className="rounded bg-[#FF4D2A]/15 px-1.5 py-0.5 text-[9.5px] font-semibold text-[#FF866B]">
                        首选
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 truncate text-[11px] text-zinc-400">
                    {item.title}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <div className="text-right">
                    <div className="font-mono text-[13.5px] font-bold text-zinc-50">
                      {item.priceFormatted}
                    </div>
                    <div className="text-[9.5px] text-zinc-500">{scope.text}</div>
                  </div>
                  {item.bookingUrl && (
                    <a
                      href={item.bookingUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-0.5 rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1 text-[10.5px] font-medium text-zinc-100 hover:border-zinc-500"
                    >
                      预订 <ExternalLink className="h-2.5 w-2.5" />
                    </a>
                  )}
                </div>
              </div>
            );
          }

          return (
            <div
              key={item.id}
              className={`p-3.5 transition-colors ${
                item.recommended
                  ? "bg-white/[0.025]"
                  : "hover:bg-white/[0.015]"
              }`}
            >
              {/* Top Row: Carrier/Provider + Price */}
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-mono text-[11px] font-bold ${
                        item.recommended
                          ? "bg-[#FF4D2A] text-white"
                          : "border border-zinc-700 bg-zinc-900 text-zinc-300"
                      }`}
                    >
                      {item.index}
                    </span>
                    <span className="truncate text-[13px] font-semibold text-zinc-100">
                      {item.provider}
                    </span>
                    {item.recommended && (
                      <span className="inline-flex items-center gap-0.5 rounded-md border border-[#FF4D2A]/40 bg-[#FF4D2A]/12 px-1.5 py-0.5 text-[9.5px] font-semibold text-[#FF866B]">
                        <Sparkles className="h-2.5 w-2.5" />
                        首选推荐
                      </span>
                    )}
                  </div>
                  <h4 className="mt-1.5 text-[14px] font-semibold leading-snug text-zinc-50">
                    {item.title}
                  </h4>
                  {item.subtitle && (
                    <p className="mt-0.5 text-[11px] text-zinc-400">
                      {item.subtitle}
                    </p>
                  )}
                </div>

                <div className="shrink-0 text-right">
                  <div className="font-mono text-[16px] font-bold tracking-tight text-zinc-50">
                    {item.priceFormatted}
                  </div>
                  <span
                    className={`mt-1 inline-block rounded-md border px-1.5 py-0.5 text-[9.5px] font-medium ${scope.cls}`}
                  >
                    {scope.text}
                  </span>
                </div>
              </div>

              {/* Fulfillment Badges */}
              {item.fulfillmentBadges.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {item.fulfillmentBadges.map((b) => (
                    <span
                      key={b}
                      className="rounded-md border border-zinc-800 bg-zinc-900/90 px-2 py-0.5 text-[10px] font-medium text-zinc-300"
                    >
                      {b}
                    </span>
                  ))}
                </div>
              )}

              {/* Soft Decision Anchor & Honest Caveat */}
              {item.verdict && (
                <p className="mt-2 text-[12px] leading-relaxed text-zinc-200">
                  {item.verdict}
                </p>
              )}
              {item.caveat && (
                <p className="mt-1 flex items-start gap-1 text-[11px] leading-snug text-zinc-400">
                  <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-[#FF4D2A]" />
                  <span>{item.caveat}</span>
                </p>
              )}

              {/* Action Closure */}
              {item.bookingUrl && (
                <div className="mt-2.5 flex items-center justify-between gap-2">
                  <a
                    href={item.bookingUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-[11px] font-semibold transition active:scale-95 ${
                      item.recommended
                        ? "bg-[#FF4D2A] text-white hover:bg-[#ff5e3d]"
                        : "border border-zinc-700 bg-zinc-900 text-zinc-100 hover:border-zinc-500"
                    }`}
                  >
                    去 {card.sourceLabel.split(" ")[0]} 核价预订
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Honest P1 Footer Disclaimer */}
      {card.priceDisclaimer && (
        <div className="flex items-center gap-1.5 border-t border-zinc-800/80 bg-[#0c0c0f] px-3.5 py-2 text-[10.5px] text-zinc-500">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
          <span>{card.priceDisclaimer}</span>
        </div>
      )}
    </div>
  );
}
