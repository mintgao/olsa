"use client";

import { Radar } from "lucide-react";
import type {
  ChatMessage,
  OlsaCard,
  PluginStatusView,
  SurfaceSlotPreference,
} from "@olsa/core";
import type {
  CapabilityRadarPluginProps,
  HotelCardPluginProps,
  ItineraryCardPluginProps,
} from "@/plugins/core-surface-plugins";
import type { OfferCardPluginProps } from "@/plugins/offer-card-plugins";
import type { PlaceCardPluginProps } from "@/plugins/place-card-plugins";
import { resolveSurfacePlugin } from "@/plugins/registry";
import type { ToolTracePluginProps } from "@/plugins/tool-trace-plugins";
import RichMarkdown from "./RichMarkdown";
import MemoryUpdatedPill from "./cards/MemoryUpdatedPill";

interface MessageStreamProps {
  messages: ChatMessage[];
  plugins: PluginStatusView[];
  surfacePrefs: Record<string, SurfaceSlotPreference>;
  reflectingMessageId?: string | null;
  onRecompareHotel?: (params: {
    hotelName: string;
    city: string;
    checkIn: string;
    checkOut: string;
    adults: number;
  }) => void;
  onConfigurePlugin: (pluginId: string) => void;
  onOpenWishlist: () => void;
  onRerunPrompt: (prompt: string) => void;
  onDismissGap: (gapId: string) => void;
}

export default function MessageStream({
  messages,
  plugins,
  surfacePrefs,
  reflectingMessageId,
  onRecompareHotel,
  onConfigurePlugin,
  onOpenWishlist,
  onRerunPrompt,
  onDismissGap,
}: MessageStreamProps) {
  const toolTracePlugin = resolveSurfacePlugin<ToolTracePluginProps>(
    "ui.tool_trace",
    surfacePrefs
  );
  const placeCardPlugin = resolveSurfacePlugin<PlaceCardPluginProps>(
    "ui.card.place",
    surfacePrefs
  );
  const offerCardPlugin = resolveSurfacePlugin<OfferCardPluginProps>(
    "ui.card.offer",
    surfacePrefs
  );
  const hotelCardPlugin = resolveSurfacePlugin<HotelCardPluginProps>(
    "ui.card.hotel",
    surfacePrefs
  );
  const itineraryCardPlugin = resolveSurfacePlugin<ItineraryCardPluginProps>(
    "ui.card.itinerary",
    surfacePrefs
  );
  const radarCardPlugin = resolveSurfacePlugin<CapabilityRadarPluginProps>(
    "ui.chrome.capability_radar",
    surfacePrefs
  );

  const renderCard = (card: OlsaCard, sourcePrompt?: string) => {
    switch (card.cardType) {
      case "poi_deck":
        return placeCardPlugin ? (
          <div key={`${card.id}-${placeCardPlugin.manifest.id}`}>
            {placeCardPlugin.render({ card })}
          </div>
        ) : null;
      case "offer_deck":
        return offerCardPlugin ? (
          <div key={`${card.id}-${offerCardPlugin.manifest.id}`}>
            {offerCardPlugin.render({ card })}
          </div>
        ) : null;
      case "spatial_itinerary":
        return itineraryCardPlugin ? (
          <div key={`${card.id}-${itineraryCardPlugin.manifest.id}`}>
            {itineraryCardPlugin.render({ card })}
          </div>
        ) : null;
      case "hotel_acc":
        return hotelCardPlugin ? (
          <div key={`${card.id}-${hotelCardPlugin.manifest.id}`}>
            {hotelCardPlugin.render({ card, onRecompare: onRecompareHotel })}
          </div>
        ) : null;
      case "memory_updated":
        return <MemoryUpdatedPill key={card.id} card={card} />;
      case "capability_upgrade":
        return radarCardPlugin ? (
          <div key={`${card.id}-${radarCardPlugin.manifest.id}`}>
            {radarCardPlugin.render({
              card,
              plugins,
              sourcePrompt,
              onConfigurePlugin,
              onOpenWishlist,
              onRerunWithNewCapability: onRerunPrompt,
              onDismissGap,
            })}
          </div>
        ) : null;
      default:
        return null;
    }
  };

  return (
    <div className="space-y-4">
      {messages.map((msg, msgIdx) => {
        if (msg.role === "user") {
          return (
            <div key={msg.id} className="flex justify-end">
              <div className="max-w-[85%] rounded-2xl rounded-br-md bg-[#F4F4F5] px-3.5 py-2.5 text-[13.5px] font-medium leading-relaxed text-[#09090B] shadow-sm">
                {msg.content}
              </div>
            </div>
          );
        }

        let sourcePrompt: string | undefined;
        for (let i = msgIdx - 1; i >= 0; i--) {
          if (messages[i].role === "user") {
            sourcePrompt = messages[i].content;
            break;
          }
        }

        const primaryCards = (msg.cards || []).filter(
          (c) => c.cardType !== "capability_upgrade"
        );
        const upgradeCards = (msg.cards || []).filter(
          (c) => c.cardType === "capability_upgrade"
        );

        return (
          <div key={msg.id} className="space-y-1.5">
            {toolTracePlugin && msg.tools && msg.tools.length > 0 && (
              <div>{toolTracePlugin.render({ tools: msg.tools })}</div>
            )}

            {msg.thinkingNotes && msg.thinkingNotes.length > 0 && (
              <div className="space-y-1 px-1">
                {msg.thinkingNotes.map((note, idx) => (
                  <p key={idx} className="text-[11px] leading-snug text-zinc-500">
                    {note}
                  </p>
                ))}
              </div>
            )}

            {primaryCards.map((card) => renderCard(card, sourcePrompt))}

            {msg.content && (
              <div className="rounded-2xl rounded-tl-md border border-zinc-800/90 bg-[#111114] px-3.5 py-3 shadow-sm">
                <RichMarkdown content={msg.content} />
              </div>
            )}

            {radarCardPlugin &&
              reflectingMessageId === msg.id &&
              upgradeCards.length === 0 && (
                <div className="mt-1.5 inline-flex items-center gap-1.5 rounded-full border border-zinc-800 bg-[#111114] px-2.5 py-1 text-[10.5px] text-zinc-400">
                  <Radar className="h-3 w-3 animate-pulse text-[#FF4D2A]" />
                  OLSA 正在复盘本轮能力短板…
                </div>
              )}

            {upgradeCards.map((card) => renderCard(card, sourcePrompt))}
          </div>
        );
      })}
    </div>
  );
}
