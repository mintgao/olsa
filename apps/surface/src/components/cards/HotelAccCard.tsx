"use client";

import { useState } from "react";
import {
  Building2,
  Calendar,
  CheckCircle2,
  ExternalLink,
  Laptop,
  Lock,
  MapPin,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import type { HotelAccCard } from "@olsa/core";
import { gatewayFetch } from "@/shell/gateway-client";

interface HotelAccCardViewProps {
  card: HotelAccCard;
  onRecompare?: (params: {
    hotelName: string;
    city: string;
    checkIn: string;
    checkOut: string;
    adults: number;
  }) => void;
}

export default function HotelAccCardView({ card, onRecompare }: HotelAccCardViewProps) {
  const [checkIn, setCheckIn] = useState(card.checkIn);
  const [checkOut, setCheckOut] = useState(card.checkOut);
  const [adults, setAdults] = useState(card.adults);
  const [editOpen, setEditOpen] = useState(false);
  const [handoffToast, setHandoffToast] = useState<string | null>(null);

  const handleMacHandoff = async (url: string) => {
    setHandoffToast("正在唤起 Mac Chrome…");
    try {
      const res = await gatewayFetch("browser-handoff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });
      const data = (await res.json()) as { ok?: boolean; message?: string; error?: string };
      setHandoffToast(
        data.ok ? data.message || "已在 Mac Chrome 打开" : data.error || "唤起失败"
      );
    } catch {
      setHandoffToast("唤起失败，请直接点渠道链接");
    }
    setTimeout(() => setHandoffToast(null), 3200);
  };

  return (
    <div className="my-2.5 overflow-hidden rounded-2xl border border-white/10 bg-[#14161b] shadow-xl">
      <div className="border-b border-white/8 px-3.5 py-3">
        <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-amber-400">
          <span className="flex items-center gap-1">
            <Building2 className="h-3.5 w-3.5" />
            四层同条件酒店比价
          </span>
          <button
            type="button"
            onClick={() => setEditOpen((v) => !v)}
            className="flex items-center gap-1 rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] text-zinc-200 active:scale-95"
          >
            <RefreshCw className="h-3 w-3" />
            改日期
          </button>
        </div>

        <h3 className="mt-1 text-[16px] font-semibold text-zinc-50">{card.hotel.name}</h3>
        <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-zinc-400">
          <span className="flex items-center gap-1">
            <MapPin className="h-3 w-3 text-zinc-500" />
            {card.hotel.address || card.hotel.city}
          </span>
          <span className="flex items-center gap-1">
            <Calendar className="h-3 w-3 text-zinc-500" />
            {card.checkIn} → {card.checkOut}（{card.nights} 晚）
          </span>
          <span className="flex items-center gap-1">
            <Users className="h-3 w-3 text-zinc-500" />
            {card.adults} 成人
          </span>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[10.5px] text-zinc-300">
            <Sparkles className="h-3 w-3 text-amber-400" />
            {card.priceModeLabel}
          </span>
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[10.5px] ${
              card.authState === "logged_in_session"
                ? "border-emerald-400/30 bg-emerald-500/15 text-emerald-200"
                : "border-sky-400/25 bg-sky-500/10 text-sky-200"
            }`}
          >
            <Lock className="h-3 w-3" />
            {card.authStateLabel}
          </span>
        </div>

        {card.priceInsight && (
          <p className="mt-1.5 text-[11px] text-emerald-300/90">{card.priceInsight}</p>
        )}

        {editOpen && (
          <div className="mt-3 rounded-xl border border-white/10 bg-black/30 p-2.5">
            <div className="grid grid-cols-2 gap-2">
              <label className="text-[10px] text-zinc-400">
                入住
                <input
                  type="date"
                  value={checkIn}
                  onChange={(e) => setCheckIn(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-white/10 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-100"
                />
              </label>
              <label className="text-[10px] text-zinc-400">
                退房
                <input
                  type="date"
                  value={checkOut}
                  onChange={(e) => setCheckOut(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-white/10 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-100"
                />
              </label>
            </div>
            <div className="mt-2 flex items-center justify-between gap-2">
              <label className="flex items-center gap-1.5 text-[11px] text-zinc-300">
                人数
                <input
                  type="number"
                  min={1}
                  max={6}
                  value={adults}
                  onChange={(e) => setAdults(Math.max(1, Number(e.target.value) || 1))}
                  className="w-14 rounded-lg border border-white/10 bg-zinc-900 px-2 py-1 text-xs text-zinc-100"
                />
              </label>
              <button
                type="button"
                onClick={() => {
                  setEditOpen(false);
                  onRecompare?.({
                    hotelName: card.hotel.name,
                    city: card.hotel.city,
                    checkIn,
                    checkOut,
                    adults,
                  });
                }}
                className="rounded-lg bg-amber-400 px-3 py-1.5 text-xs font-semibold text-zinc-950 active:bg-amber-300"
              >
                重新刷新比价
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="flex items-start gap-2 border-b border-amber-400/15 bg-amber-500/[0.06] px-3.5 py-2 text-[11px] leading-relaxed text-amber-100/90">
        <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
        <span>{card.loyaltyNote}</span>
      </div>

      <div className="space-y-3 p-3.5">
        {card.rateGroups.map((group) => (
          <div key={group.title}>
            <div className="mb-1.5">
              <h4 className="text-xs font-semibold text-zinc-100">{group.title}</h4>
              <p className="text-[10.5px] text-zinc-400">{group.subtitle}</p>
            </div>
            <div className="space-y-1.5">
              {group.quotes.map((q) => (
                <div
                  key={`${group.policyType}-${q.channel}`}
                  className={`flex items-center justify-between gap-2 rounded-xl border p-2.5 ${
                    q.isLowest
                      ? "border-amber-400/50 bg-amber-500/[0.07]"
                      : "border-white/8 bg-[#1b1e25]"
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-[13px] font-semibold text-zinc-50">
                        {q.channel}
                      </span>
                      {q.channelType === "official" && (
                        <span className="shrink-0 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[9.5px] font-medium text-emerald-300">
                          官方
                        </span>
                      )}
                      {q.isLowest && (
                        <span className="shrink-0 rounded bg-amber-400/20 px-1.5 py-0.5 text-[9.5px] font-medium text-amber-300">
                          推荐基准
                        </span>
                      )}
                      {q.isLowestRefundable && !q.isLowest && (
                        <span className="shrink-0 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[9.5px] font-medium text-emerald-300">
                          最低可退
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-[11px] font-medium text-amber-300/95">
                      {q.priceLabel}
                    </p>
                    <p className="mt-0.5 line-clamp-2 text-[10.5px] text-zinc-400">
                      {q.perkNote}
                    </p>
                  </div>

                  <div className="flex shrink-0 flex-col gap-1">
                    <a
                      href={q.deepLink}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center justify-center gap-1 rounded-lg bg-white/10 px-2.5 py-1.5 text-[11px] font-medium text-zinc-100 active:bg-white/20"
                    >
                      <ExternalLink className="h-3 w-3" />
                      打开
                    </a>
                    <button
                      type="button"
                      onClick={() => handleMacHandoff(q.deepLink)}
                      title="在本机 Chrome 打开，复用已登录会员 Cookie"
                      className="flex items-center justify-center gap-1 rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1 text-[10px] text-zinc-300 active:bg-white/10"
                    >
                      <Laptop className="h-3 w-3" />
                      Mac
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}

        {handoffToast && (
          <div className="flex items-center gap-1.5 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-200">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            {handoffToast}
          </div>
        )}
      </div>
    </div>
  );
}
