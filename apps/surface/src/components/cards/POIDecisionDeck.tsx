"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  BedDouble,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Coffee,
  Copy,
  ExternalLink,
  Globe,
  Images,
  Landmark,
  Map as MapIcon,
  MapPin,
  Navigation,
  Phone,
  ShieldAlert,
  ShieldCheck,
  Star,
  Utensils,
  Wine,
  X,
} from "lucide-react";
import type { CanonicalPlace, POIDeckCard, PlaceDisplayMode } from "@olsa/core";

const MapCanvas = dynamic(() => import("./MapCanvas"), {
  ssr: false,
  loading: () => (
    <div className="flex h-48 w-full items-center justify-center bg-zinc-900/90 text-xs text-zinc-400">
      正在加载开源矢量地图…
    </div>
  ),
});

function fmtDist(m?: number): string {
  if (m === undefined) return "";
  return m < 1000 ? `${Math.round(m)}m` : `${(m / 1000).toFixed(1)}km`;
}

function CategoryGlyph({ category }: { category: string }) {
  const s = (category || "").toLowerCase();
  if (/(酒|bar|pub|wine|bistro|izakaya|cocktail)/i.test(s)) {
    return <Wine className="h-3 w-3 text-amber-300" />;
  }
  if (/(咖啡|cafe|coffee|茶)/i.test(s)) {
    return <Coffee className="h-3 w-3 text-amber-300" />;
  }
  if (/(酒店|hotel|宿|度假|resort)/i.test(s)) {
    return <BedDouble className="h-3 w-3 text-sky-300" />;
  }
  if (/(展|博物|美术|地标|景点|公园|museum|gallery|sight)/i.test(s)) {
    return <Landmark className="h-3 w-3 text-violet-300" />;
  }
  if (/(餐|菜|面|锅|烤|食|food|restaurant)/i.test(s)) {
    return <Utensils className="h-3 w-3 text-emerald-300" />;
  }
  return <MapPin className="h-3 w-3 text-zinc-300" />;
}

function modeBadge(mode: PlaceDisplayMode) {
  switch (mode) {
    case "action":
      return {
        label: "临门核验",
        cls: "border-emerald-400/30 bg-emerald-500/12 text-emerald-300",
      };
    case "narrow":
      return {
        label: "聚焦对比",
        cls: "border-violet-400/30 bg-violet-500/12 text-violet-200",
      };
    default:
      return {
        label: "探索列表",
        cls: "border-amber-400/30 bg-amber-400/12 text-amber-300",
      };
  }
}

function verifyBadge(status?: CanonicalPlace["verifyStatus"]) {
  if (status === "open_verified") {
    return {
      text: "在营已核",
      icon: ShieldCheck,
      cls: "border-emerald-400/30 bg-emerald-500/15 text-emerald-300",
    };
  }
  if (status === "closed_warning") {
    return {
      text: "疑似歇业/闭馆",
      icon: ShieldAlert,
      cls: "border-red-400/35 bg-red-500/15 text-red-300",
    };
  }
  if (status === "check_before_go") {
    return {
      text: "行前确认",
      icon: AlertTriangle,
      cls: "border-amber-400/30 bg-amber-500/15 text-amber-200",
    };
  }
  return null;
}

export type PlaceCardLayoutVariant = "media_right" | "media_left" | "compact";

function CategoryTileFallback({ category }: { category: string }) {
  const s = (category || "").toLowerCase();
  const isWine = /(酒|bar|pub|wine|bistro|izakaya|cocktail)/i.test(s);
  const isCoffee = /(咖啡|cafe|coffee|茶)/i.test(s);
  const isHotel = /(酒店|hotel|宿|度假|resort)/i.test(s);
  const isSight = /(展|博物|美术|地标|景点|公园|museum|gallery|sight)/i.test(s);
  const bg = isWine
    ? "from-amber-500/20 to-rose-500/15 border-amber-400/25"
    : isCoffee
    ? "from-amber-600/20 to-orange-500/15 border-amber-400/25"
    : isHotel
    ? "from-sky-500/20 to-indigo-500/15 border-sky-400/25"
    : isSight
    ? "from-violet-500/20 to-fuchsia-500/15 border-violet-400/25"
    : "from-emerald-500/20 to-teal-500/15 border-emerald-400/25";

  return (
    <div
      className={`flex h-[88px] w-[88px] shrink-0 flex-col items-center justify-center gap-1 rounded-xl border bg-gradient-to-br sm:h-[96px] sm:w-[96px] ${bg}`}
    >
      <div className="scale-150">
        <CategoryGlyph category={category} />
      </div>
      <span className="max-w-[76px] truncate text-[9.5px] font-medium text-zinc-200/90">
        {category || "地点"}
      </span>
    </div>
  );
}

function FullRowMediaBand({
  placeName,
  media,
  onBrokenUrl,
  onOpenLightbox,
  children,
}: {
  placeName: string;
  media: NonNullable<CanonicalPlace["media"]>;
  onBrokenUrl: (url: string) => void;
  onOpenLightbox: (index: number) => void;
  children: React.ReactNode;
}) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startScrollLeft: number;
    moved: boolean;
  }>({
    active: false,
    pointerId: -1,
    startX: 0,
    startScrollLeft: 0,
    moved: false,
  });
  const suppressClickUntilRef = useRef(0);

  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(true);
  const [isDragging, setIsDragging] = useState(false);

  const syncScrollState = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    setCanScrollLeft(el.scrollLeft > 16);
    setCanScrollRight(maxScroll - el.scrollLeft > 12);
  }, []);

  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    syncScrollState();
    const ro = new ResizeObserver(() => syncScrollState());
    ro.observe(el);
    return () => ro.disconnect();
  }, [syncScrollState, media.length]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Only enable mouse click-and-drag; let touch/pen use native inertial scrolling
    if (e.pointerType !== "mouse" || e.button !== 0) return;
    const el = trackRef.current;
    if (!el) return;
    dragRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startScrollLeft: el.scrollLeft,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag.active || e.pointerId !== drag.pointerId) return;
    const el = trackRef.current;
    if (!el) return;
    const dx = e.clientX - drag.startX;
    if (!drag.moved && Math.abs(dx) > 6) {
      drag.moved = true;
      setIsDragging(true);
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        // ignore if pointer capture unsupported
      }
    }
    if (drag.moved) {
      el.scrollLeft = drag.startScrollLeft - dx;
    }
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag.active || e.pointerId !== drag.pointerId) return;
    const el = trackRef.current;
    if (drag.moved) {
      suppressClickUntilRef.current = Date.now() + 180;
      try {
        el?.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }
    drag.active = false;
    drag.moved = false;
    setIsDragging(false);
    syncScrollState();
  };

  const slideToPhotos = (e: React.MouseEvent) => {
    e.stopPropagation();
    const el = trackRef.current;
    if (!el) return;
    const step = Math.max(220, Math.round(el.clientWidth * 0.72));
    el.scrollBy({ left: step, behavior: "smooth" });
  };

  const slideBackToInfo = (e: React.MouseEvent) => {
    e.stopPropagation();
    const el = trackRef.current;
    if (!el) return;
    el.scrollTo({ left: 0, behavior: "smooth" });
  };

  return (
    <div className="group/band relative -mx-3.5">
      <div
        ref={trackRef}
        onScroll={syncScrollState}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        className={`no-scrollbar flex items-stretch gap-2.5 overflow-x-auto overscroll-x-contain px-3.5 scroll-px-3.5 ${
          isDragging ? "cursor-grabbing select-none snap-none" : "cursor-grab snap-x snap-proximity"
        }`}
      >
        {/* Slide 0: Structured POI Info Panel (glides left smoothly when browsing full-row photos) */}
        <div className="w-[66%] min-w-[212px] max-w-[385px] shrink-0 snap-start">
          {children}
        </div>

        {/* Slides 1..N: Full-Row Panoramic Photo Strip */}
        {media.map((m, idx) => (
          <button
            key={m.url}
            type="button"
            draggable={false}
            onClick={(e) => {
              e.stopPropagation();
              if (Date.now() < suppressClickUntilRef.current) return;
              onOpenLightbox(idx);
            }}
            className="group/photo relative min-h-[146px] w-[172px] shrink-0 snap-start self-stretch overflow-hidden rounded-xl border border-white/10 bg-zinc-900 sm:min-h-[164px] sm:w-[216px]"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={m.url}
              alt={m.caption || placeName}
              loading="lazy"
              draggable={false}
              referrerPolicy="no-referrer"
              onError={() => onBrokenUrl(m.url)}
              className="absolute inset-0 h-full w-full object-cover transition-transform duration-200 group-hover/photo:scale-[1.03]"
            />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-black/65 via-black/20 to-transparent" />
            <div className="pointer-events-none absolute bottom-1.5 left-1.5 right-1.5 flex items-center gap-1.5">
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-black/75 px-2 py-0.5 font-mono text-[10px] font-medium text-zinc-100 backdrop-blur-sm">
                <Images className="h-2.5 w-2.5 text-[#FF4D2A]" />
                {idx + 1}/{media.length}
              </span>
              {m.caption && (
                <span className="truncate text-[10px] text-zinc-200/95">
                  {m.caption}
                </span>
              )}
            </div>
          </button>
        ))}
      </div>

      {/* Left Edge Return-to-Info Cue (appears once slid into full-row gallery mode) */}
      {canScrollLeft && (
        <>
          <div className="pointer-events-none absolute inset-y-0 left-0 w-10 bg-gradient-to-r from-[#111114]/90 to-transparent" />
          <button
            type="button"
            onClick={slideBackToInfo}
            aria-label="滑回店铺信息"
            title="滑回店铺信息"
            className="absolute left-2 top-1/2 z-10 inline-flex -translate-y-1/2 items-center gap-0.5 rounded-full border border-zinc-700 bg-black/80 px-2 py-1 text-[10.5px] font-medium text-zinc-100 shadow-lg backdrop-blur-md transition hover:border-[#FF4D2A]/70 hover:bg-black active:scale-95"
          >
            <ChevronLeft className="h-3.5 w-3.5 text-[#FF4D2A]" />
            信息
          </button>
        </>
      )}

      {/* Right Edge Full-Row Gallery Cue (glides whole row left into panoramic photos) */}
      {canScrollRight && (
        <>
          <div className="pointer-events-none absolute inset-y-0 right-0 w-9 bg-gradient-to-l from-[#111114]/85 to-transparent" />
          <button
            type="button"
            onClick={slideToPhotos}
            aria-label="整行左滑看更多实景图"
            title="整行左滑看更多实景图"
            className="absolute right-2 top-1/2 z-10 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full border border-zinc-700 bg-black/75 text-zinc-100 shadow-lg backdrop-blur-md transition hover:border-[#FF4D2A]/70 hover:bg-black active:scale-95"
          >
            <ChevronRight className="h-4 w-4 text-[#FF4D2A]" />
          </button>
        </>
      )}
    </div>
  );
}

export default function POIDecisionDeck({
  card,
  layout = "media_right",
}: {
  card: POIDeckCard;
  layout?: PlaceCardLayoutVariant;
}) {
  const mode: PlaceDisplayMode = card.displayMode || "explore";
  const [activeId, setActiveId] = useState<string | undefined>(card.items[0]?.id);
  const [mapOpen, setMapOpen] = useState(mode === "explore");
  const [showAll, setShowAll] = useState(mode !== "explore" || card.items.length <= 3);
  const [brokenUrls, setBrokenUrls] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<{
    placeName: string;
    urls: string[];
    index: number;
  } | null>(null);

  const mapMarkers = useMemo(
    () =>
      card.items.map((it) => ({
        id: it.id,
        index: it.index,
        name: it.name,
        lat: it.lat,
        lng: it.lng,
        rating: it.rating,
      })),
    [card.items]
  );

  const selectAndScroll = (id: string) => {
    setActiveId(id);
    // Ensure hidden folded items expand if marker clicked on map
    const idx = card.items.findIndex((i) => i.id === id);
    if (idx >= 3 && !showAll) setShowAll(true);
    setTimeout(() => {
      const el = document.getElementById(`poi-row-${card.id}-${id}`);
      el?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }, 60);
  };

  const handleCopyScript = (id: string, text: string) => {
    navigator.clipboard?.writeText(text).then(() => {
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    });
  };

  const visibleItems = showAll ? card.items : card.items.slice(0, 3);
  const hiddenCount = Math.max(0, card.items.length - visibleItems.length);
  const mb = modeBadge(mode);

  return (
    <div className="my-2.5 overflow-hidden rounded-2xl border border-zinc-800 bg-[#111114] shadow-xl">
      {/* Header */}
      <div className="flex items-start justify-between gap-2.5 border-b border-zinc-800/80 px-3.5 py-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
            <span className="rounded-md border border-zinc-700/90 bg-zinc-900 px-1.5 py-0.5 font-medium text-zinc-200">
              {mb.label}
            </span>
            <span className="flex items-center gap-1 truncate font-mono text-[10px] text-zinc-400">
              <MapPin className="h-3 w-3 shrink-0 text-[#FF4D2A]" />
              {card.providerLabel}
              {card.reviewProviderLabel ? ` · ${card.reviewProviderLabel}` : ""}
            </span>
          </div>
          <h3 className="mt-1 truncate text-[15px] font-semibold tracking-tight text-zinc-50">
            {card.title}
          </h3>
          {card.subtitle && (
            <p className="mt-0.5 text-[11px] text-zinc-400">{card.subtitle}</p>
          )}
        </div>

        {card.items.length > 0 && (
          <button
            type="button"
            onClick={() => setMapOpen((v) => !v)}
            className="flex shrink-0 items-center gap-1 rounded-full border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-[11px] text-zinc-200 hover:border-zinc-600 active:scale-95"
          >
            <MapIcon className="h-3.5 w-3.5 text-[#FF4D2A]" />
            {mapOpen ? "收起地图" : "看地图"}
          </button>
        )}
      </div>

      {/* Collapsible Vector Map (Expanded in explore, compact collapsed strip in narrow/action) */}
      {card.items.length > 0 && mapOpen && (
        <div className="border-b border-white/8">
          <MapCanvas
            markers={mapMarkers}
            activeId={activeId}
            heightClass="h-44 sm:h-52"
            onSelectMarker={selectAndScroll}
          />
        </div>
      )}

      {/* Vertical Homogeneous Modular Place Rows (Layout B: Left Info + Right Media Rail / Full-Width Auto-Collapse) */}
      {card.items.length === 0 ? (
        <div className="px-4 py-6 text-center text-xs text-zinc-400">
          当前地图插件未命中候选，可在右上角「能力插槽」接入高德或 Google Places 增强覆盖。
        </div>
      ) : (
        <div className="divide-y divide-white/[0.06]">
          {visibleItems.map((item) => {
            const isActive = item.id === activeId;
            const validMedia = (item.media || []).filter((m) => !brokenUrls[m.url]);
            const hasMedia = validMedia.length > 0;
            const hasRating =
              typeof item.rating === "number" && Number.isFinite(item.rating) && item.rating > 0;
            const trustPills = (item.trustBadges || []).filter(Boolean).slice(0, 2);
            const vBadge = verifyBadge(item.verifyStatus);

            const infoColumn = (
              <div className="min-w-0 flex-1">
                {/* Row 1: Identity & Distance */}
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-mono text-[11px] font-bold ${
                        isActive
                          ? "bg-[#FF4D2A] text-white"
                          : "border border-zinc-700 bg-zinc-900 text-zinc-300"
                      }`}
                    >
                      {item.index}
                    </span>
                    <h4 className="truncate text-[14.5px] font-semibold text-zinc-50">
                      {item.name}
                    </h4>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {vBadge && (
                      <span
                        className={`inline-flex items-center gap-0.5 rounded-md border px-1.5 py-0.5 text-[9.5px] font-medium ${vBadge.cls}`}
                      >
                        <vBadge.icon className="h-2.5 w-2.5" />
                        {vBadge.text}
                      </span>
                    )}
                    {item.distanceMeters !== undefined && (
                      <span className="rounded-md bg-white/8 px-1.5 py-0.5 text-[10px] font-medium text-zinc-300">
                        {fmtDist(item.distanceMeters)}
                      </span>
                    )}
                  </div>
                </div>

                {/* Row 2: 3-Tier Credibility Strip (NEVER "No score yet"!) */}
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                  {hasRating ? (
                    <>
                      <span className="inline-flex items-center gap-0.5 font-semibold text-amber-300">
                        <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                        {item.rating!.toFixed(1)}
                        {item.reviewCount ? (
                          <span className="font-normal text-zinc-400">
                            ({item.reviewCount})
                          </span>
                        ) : null}
                      </span>
                      {item.priceLevel && (
                        <span className="font-medium text-zinc-200">
                          {item.priceLevel}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1 rounded bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-zinc-300">
                        <CategoryGlyph category={item.category} />
                        {item.category}
                      </span>
                    </>
                  ) : trustPills.length > 0 ? (
                    <>
                      {trustPills.map((badge) => (
                        <span
                          key={badge}
                          className="rounded-md border border-amber-400/25 bg-amber-400/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-200"
                        >
                          {badge}
                        </span>
                      ))}
                      {item.priceLevel && (
                        <span className="text-[10.5px] text-zinc-300">
                          {item.priceLevel}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1 rounded bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-zinc-400">
                        <CategoryGlyph category={item.category} />
                        {item.category}
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="inline-flex items-center gap-1 rounded bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-zinc-300">
                        <CategoryGlyph category={item.category} />
                        {item.category}
                      </span>
                      {item.priceLevel && (
                        <span className="text-[10.5px] text-zinc-300">
                          {item.priceLevel}
                        </span>
                      )}
                      {item.tags.slice(0, 2).map((tag) => (
                        <span
                          key={tag}
                          className="rounded border border-white/10 px-1.5 py-0.5 text-[10px] text-zinc-400"
                        >
                          {tag}
                        </span>
                      ))}
                    </>
                  )}
                </div>

                {/* Row 3: Query-Grounded Decision Anchor */}
                {(item.editorialSummary || item.communitySnippet) && (
                  <p
                    className={`mt-2 text-[12px] leading-relaxed text-zinc-200 ${
                      mode === "explore" ? "line-clamp-2" : "line-clamp-3"
                    }`}
                  >
                    {item.editorialSummary || item.communitySnippet}
                  </p>
                )}

                {/* Row 4: Honest Tradeoff / Pitfall Caveat (Pillar 1 & 2) */}
                {item.caveat && (
                  <p className="mt-1.5 flex items-start gap-1 text-[11px] leading-snug text-amber-200/85">
                    <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-amber-400" />
                    <span>{item.caveat}</span>
                  </p>
                )}

                {/* Row 5: Opening Hours & Address */}
                <div className="mt-2 space-y-1 text-[11px] text-zinc-400">
                  {item.openingHours && (
                    <div className="flex items-center gap-1 text-emerald-300/90">
                      <Clock className="h-3 w-3 shrink-0" />
                      <span className="truncate">{item.openingHours}</span>
                    </div>
                  )}
                  {item.address && (
                    <div className="truncate text-zinc-400">{item.address}</div>
                  )}
                </div>
              </div>
            );

            return (
              <div
                key={item.id}
                id={`poi-row-${card.id}-${item.id}`}
                onClick={() => setActiveId(item.id)}
                className={`p-3.5 transition-colors ${
                  isActive ? "bg-amber-500/[0.055]" : "hover:bg-white/[0.02]"
                }`}
              >
                {/* Layout Variant Core:
                    - media_right + hasMedia (B版): Full-row unified horizontal swipe track (info glides left, photos expand full-row)
                    - media_right + !hasMedia (B版): Full-width auto-collapse
                    - media_left (A版): Fixed left visual cover + right info (wooden-barrel homogeneity)
                    - compact: Text-only high-density */}
                {layout === "media_right" && hasMedia ? (
                  <FullRowMediaBand
                    placeName={item.name}
                    media={validMedia}
                    onBrokenUrl={(url) =>
                      setBrokenUrls((prev) => ({ ...prev, [url]: true }))
                    }
                    onOpenLightbox={(idx) =>
                      setLightbox({
                        placeName: item.name,
                        urls: validMedia.map((x) => x.url),
                        index: idx,
                      })
                    }
                  >
                    {infoColumn}
                  </FullRowMediaBand>
                ) : (
                  <div className="flex items-start gap-3">
                    {/* Left Visual Column (Layout A: Media-Left strict homogeneity with category visual fallback) */}
                    {layout === "media_left" &&
                      (hasMedia ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setLightbox({
                              placeName: item.name,
                              urls: validMedia.map((x) => x.url),
                              index: 0,
                            });
                          }}
                          className="group relative h-[88px] w-[88px] shrink-0 overflow-hidden rounded-xl border border-white/10 bg-zinc-900 sm:h-[96px] sm:w-[96px]"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={validMedia[0].url}
                            alt={validMedia[0].caption || item.name}
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            onError={() =>
                              setBrokenUrls((prev) => ({
                                ...prev,
                                [validMedia[0].url]: true,
                              }))
                            }
                            className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                          />
                          {validMedia.length > 1 && (
                            <span className="absolute bottom-1 right-1 inline-flex items-center gap-0.5 rounded-full bg-black/70 px-1.5 py-0.5 text-[9px] font-medium text-zinc-100">
                              <Images className="h-2.5 w-2.5" />
                              {validMedia.length}
                            </span>
                          )}
                        </button>
                      ) : (
                        <CategoryTileFallback category={item.category} />
                      ))}

                    {infoColumn}
                  </div>
                )}

                {/* Action Mode / Verification Ask Script (Full Width beneath the 2-column body) */}
                {item.askScript && (
                  <div className="mt-2.5 flex items-start justify-between gap-2 rounded-xl border border-zinc-800 bg-[#18181b] px-2.5 py-2 text-[11px] text-zinc-200">
                    <span className="leading-relaxed">
                      <strong className="font-semibold text-[#FF7A5E]">电话/到店直问：</strong>
                      “{item.askScript}”
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleCopyScript(item.id, item.askScript!);
                      }}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1 text-[10px] text-zinc-200 hover:border-zinc-500"
                    >
                      {copiedId === item.id ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-400" />
                          已复制
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          复制
                        </>
                      )}
                    </button>
                  </div>
                )}

                {/* Bottom Action Strip (Clean Last-Mile Closure) */}
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  <a
                    href={item.appleMapsUrl}
                    target="_blank"
                    rel="noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1 text-[11px] font-medium text-zinc-100 hover:bg-white/15 active:scale-95"
                  >
                    <Navigation className="h-3 w-3" />
                    Apple 地图
                  </a>
                  <a
                    href={item.googleMapsUrl}
                    target="_blank"
                    rel="noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:bg-white/10 active:scale-95"
                  >
                    <ExternalLink className="h-3 w-3" />
                    Google
                  </a>
                  {item.phone && (
                    <a
                      href={`tel:${item.phone.split(";")[0].trim()}`}
                      onClick={(e) => e.stopPropagation()}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/25 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-200 hover:bg-emerald-500/20"
                    >
                      <Phone className="h-3 w-3" />
                      {item.phone.split(";")[0].trim()}
                    </a>
                  )}
                  {item.website && (
                    <a
                      href={item.website}
                      target="_blank"
                      rel="noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[11px] text-zinc-300 hover:bg-white/10"
                    >
                      <Globe className="h-3 w-3" />
                      官网
                    </a>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Fold / Expand Bar for ≥4 places */}
      {card.items.length > 3 && (
        <button
          type="button"
          onClick={() => setShowAll((v) => !v)}
          className="flex w-full items-center justify-center gap-1 border-t border-white/8 bg-white/[0.02] py-2.5 text-[11.5px] font-medium text-zinc-300 hover:bg-white/[0.05]"
        >
          {showAll ? (
            <>
              收起列表 <ChevronUp className="h-3.5 w-3.5" />
            </>
          ) : (
            <>
              展开其余 {hiddenCount} 家候选（共 {card.items.length} 家）{" "}
              <ChevronDown className="h-3.5 w-3.5" />
            </>
          )}
        </button>
      )}

      {/* Photo Lightbox Modal */}
      {lightbox && (
        <div
          onClick={() => setLightbox(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-md overflow-hidden rounded-2xl border border-white/15 bg-[#12141a] shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-white/10 px-3.5 py-2.5 text-xs text-zinc-200">
              <span className="truncate font-medium">
                {lightbox.placeName}（{lightbox.index + 1}/{lightbox.urls.length}）
              </span>
              <button
                type="button"
                onClick={() => setLightbox(null)}
                className="rounded-full bg-white/10 p-1 text-zinc-300"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="relative flex aspect-[4/3] items-center justify-center bg-black">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={lightbox.urls[lightbox.index]}
                alt={lightbox.placeName}
                referrerPolicy="no-referrer"
                className="max-h-full max-w-full object-contain"
              />
              {lightbox.urls.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setLightbox((prev) =>
                        prev
                          ? {
                              ...prev,
                              index:
                                (prev.index - 1 + prev.urls.length) % prev.urls.length,
                            }
                          : null
                      )
                    }
                    className="absolute left-2 rounded-full bg-black/65 p-1.5 text-zinc-100"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setLightbox((prev) =>
                        prev
                          ? { ...prev, index: (prev.index + 1) % prev.urls.length }
                          : null
                      )
                    }
                    className="absolute right-2 rounded-full bg-black/65 p-1.5 text-zinc-100"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
