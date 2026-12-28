"use client";

import dynamic from "next/dynamic";
import { useMemo, useState } from "react";
import {
  Cloud,
  CloudRain,
  CloudSnow,
  Compass,
  ExternalLink,
  Footprints,
  Navigation,
  ShieldAlert,
  Sparkles,
  Sun,
  Zap,
} from "lucide-react";
import type { SpatialItineraryCard } from "@olsa/core";

const MapCanvas = dynamic(() => import("./MapCanvas"), {
  ssr: false,
  loading: () => (
    <div className="flex h-52 w-full items-center justify-center bg-zinc-900 text-xs text-zinc-400">
      正在计算并绘制街区折线…
    </div>
  ),
});

function WeatherIcon({ icon }: { icon: "sun" | "cloud" | "rain" | "snow" | "storm" }) {
  switch (icon) {
    case "sun":
      return <Sun className="h-3.5 w-3.5 text-amber-400" />;
    case "rain":
      return <CloudRain className="h-3.5 w-3.5 text-sky-400" />;
    case "snow":
      return <CloudSnow className="h-3.5 w-3.5 text-cyan-200" />;
    case "storm":
      return <Zap className="h-3.5 w-3.5 text-yellow-300" />;
    default:
      return <Cloud className="h-3.5 w-3.5 text-zinc-300" />;
  }
}

export default function SpatialItineraryCardView({
  card,
}: {
  card: SpatialItineraryCard;
}) {
  const [dayIdx, setDayIdx] = useState(0);
  const activeDay = card.days[dayIdx] || card.days[0];
  const [activeStopId, setActiveStopId] = useState<string | undefined>(
    activeDay?.stops[0]?.id
  );

  const markers = useMemo(
    () =>
      (activeDay?.stops || []).map((s) => ({
        id: s.id,
        index: s.index,
        name: s.name,
        lat: s.lat,
        lng: s.lng,
        accent: "amber" as const,
      })),
    [activeDay]
  );

  if (!activeDay) return null;

  return (
    <div className="my-2.5 overflow-hidden rounded-2xl border border-white/10 bg-[#14161b] shadow-xl">
      <div className="border-b border-white/8 px-3.5 py-3">
        <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-amber-400">
          <span className="flex items-center gap-1">
            <Compass className="h-3.5 w-3.5" />
            路线插件：{card.providerLabel}
          </span>
          <span className="rounded-full bg-white/8 px-2 py-0.5 text-[10px] text-zinc-300">
            总{card.travelMode === "foot" ? "步行" : "驾车"} {card.totalKm} km
          </span>
        </div>
        <h3 className="mt-1 text-[15px] font-semibold text-zinc-50">{card.title}</h3>

        <div className="no-scrollbar mt-2.5 flex gap-1.5 overflow-x-auto">
          {card.days.map((d, idx) => (
            <button
              key={d.dayNumber}
              type="button"
              onClick={() => {
                setDayIdx(idx);
                setActiveStopId(d.stops[0]?.id);
              }}
              className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
                idx === dayIdx
                  ? "bg-amber-400 text-zinc-950"
                  : "border border-white/10 bg-white/5 text-zinc-300"
              }`}
            >
              Day {d.dayNumber}
              {d.date ? ` · ${d.date.slice(5)}` : ""}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/6 bg-black/20 px-3.5 py-2 text-[11px]">
        <span className="font-medium text-zinc-200">{activeDay.theme}</span>
        {activeDay.weather && (
          <span className="flex items-center gap-1 rounded-full bg-white/6 px-2 py-0.5 text-zinc-200">
            <WeatherIcon icon={activeDay.weather.icon} />
            {activeDay.weather.condition} {activeDay.weather.tempMinC}–
            {activeDay.weather.tempMaxC}°C
            {activeDay.weather.rainProbPct >= 30
              ? ` · 🌧 ${activeDay.weather.rainProbPct}%`
              : ""}
          </span>
        )}
      </div>

      {activeDay.reorderedForFlow && activeDay.savedKm && (
        <div className="flex items-center gap-1.5 border-b border-emerald-500/20 bg-emerald-500/10 px-3.5 py-1.5 text-[11px] text-emerald-300">
          <Sparkles className="h-3.5 w-3.5 shrink-0" />
          已自动优化动线顺序，避免折返，节省约 {activeDay.savedKm} km 路程
        </div>
      )}

      <MapCanvas
        markers={markers}
        activeId={activeStopId}
        routeGeoJson={activeDay.routeGeoJson}
        heightClass="h-52 sm:h-60"
        onSelectMarker={(id) => setActiveStopId(id)}
      />

      <div className="px-3.5 py-3">
        {activeDay.stops.map((stop, idx) => {
          const isActive = stop.id === activeStopId;
          return (
            <div key={stop.id}>
              <div
                onClick={() => setActiveStopId(stop.id)}
                className={`rounded-xl border p-3 transition-colors ${
                  isActive
                    ? "border-amber-400/60 bg-amber-500/[0.06]"
                    : "border-white/8 bg-[#1b1e25]"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-400 text-[11px] font-bold text-zinc-950">
                      {stop.index}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[13.5px] font-semibold text-zinc-50">
                          {stop.name}
                        </span>
                        {stop.category && (
                          <span className="rounded bg-white/8 px-1.5 py-0.5 text-[10px] text-zinc-300">
                            {stop.category}
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 flex items-center gap-2 text-[11px] text-zinc-400">
                        {stop.timeSlot && <span>{stop.timeSlot}</span>}
                        {stop.durationMins && <span>建议停留 {stop.durationMins} 分钟</span>}
                      </div>
                    </div>
                  </div>
                  <a
                    href={stop.appleMapsUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="shrink-0 rounded-lg border border-white/10 bg-white/5 p-1.5 text-zinc-300 active:bg-white/15"
                    aria-label="在 Apple 地图打开"
                  >
                    <Navigation className="h-3.5 w-3.5" />
                  </a>
                </div>
                <p className="mt-2 text-[12px] leading-relaxed text-zinc-300">
                  {stop.tip}
                </p>
                {stop.backupOption && (
                  <div className="mt-2 flex items-start gap-1.5 rounded-lg border border-sky-400/20 bg-sky-500/10 px-2.5 py-1.5 text-[11px] text-sky-200">
                    <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-400" />
                    <span>
                      <strong className="font-medium">平替预案：</strong>
                      {stop.backupOption}
                    </span>
                  </div>
                )}
              </div>

              {stop.legToNext && idx < activeDay.stops.length - 1 && (
                <div className="ml-5 flex items-center gap-2 border-l border-dashed border-amber-400/40 py-1.5 pl-4 text-[11px] text-amber-300/90">
                  <Footprints className="h-3.5 w-3.5" />
                  <span>
                    {stop.legToNext.mode === "foot" ? "步行" : "驾车"}约{" "}
                    {stop.legToNext.durationMins} 分钟 · {stop.legToNext.distanceKm} km
                  </span>
                </div>
              )}
            </div>
          );
        })}

        <div className="mt-3 flex gap-2 border-t border-white/8 pt-3">
          <a
            href={activeDay.googleMapsRouteUrl}
            target="_blank"
            rel="noreferrer"
            className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-amber-400 py-2.5 text-xs font-semibold text-zinc-950 active:bg-amber-300"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            一键导入 Google 完整路线
          </a>
          <a
            href={activeDay.appleMapsFirstStopUrl}
            target="_blank"
            rel="noreferrer"
            className="flex items-center justify-center gap-1.5 rounded-xl border border-white/12 bg-white/5 px-3.5 py-2.5 text-xs font-medium text-zinc-100 active:bg-white/10"
          >
            <Navigation className="h-3.5 w-3.5" />
            首站导航
          </a>
        </div>
      </div>
    </div>
  );
}
