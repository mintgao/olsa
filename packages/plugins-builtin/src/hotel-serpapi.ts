import type {
  HotelAccCard,
  HotelChannelQuote,
  HotelCommercePlugin,
  HotelRateGroup,
} from "@olsa/core";
import {
  buildAppleMapsUrl,
  buildGoogleMapsUrl,
  daysBetween,
  getFutureDateStrings,
  makeId,
} from "./shared/geo-utils";
import { extractLoyaltyNote } from "./shared/hotel-utils";

export const hotelSerpApiPlugin: HotelCommercePlugin = {
  manifest: {
    id: "olsa.commerce.hotel-serpapi",
    name: "SerpApi 全网酒店实价",
    shortName: "SerpApi 实价",
    version: "0.1.0",
    slot: "commerce.hotel",
    tier: "enhanced",
    regions: ["GLOBAL", "CN", "JP", "US", "EU"],
    authMode: "api_key",
    priority: 60,
    providesSignals: ["live_hotel_rates", "refundable_policy", "multi_ota_compare"],
    description: "通过 SerpApi Google Hotels 接口稳定获取跨平台含税实时报价，不依赖本机浏览器。",
    upgradePitch: "接入 SerpApi Key 后，在无 Chrome 的云端/手机部署模式下也能稳定直出多 OTA 实时报价。",
    setupGuideUrl: "https://serpapi.com/manage-api-key",
    configFields: [
      {
        key: "apiKey",
        label: "SerpApi Key",
        type: "secret",
        required: true,
        placeholder: "输入 SerpApi Private Key",
      },
    ],
    defaultEnabled: true,
  },

  isReady(ctx) {
    return Boolean(ctx.settings.apiKey?.trim());
  },

  getAuthState(ctx) {
    return ctx.settings.apiKey?.trim() ? "api_authenticated" : "unconfigured";
  },

  async compareHotel(input, ctx, geocodeFn) {
    const apiKey = ctx.settings.apiKey?.trim();
    if (!apiKey) {
      return {
        summaryText: "未配置 SerpApi Key。",
        signals: [],
        evidenceLevel: "live_api",
        authState: "unconfigured",
      };
    }

    const defaults = getFutureDateStrings(14, 2);
    const checkIn = input.checkIn || defaults.checkIn;
    const checkOut = input.checkOut || defaults.checkOut;
    const nights = daysBetween(checkIn, checkOut);
    const adults = Math.max(1, input.adults ?? 2);
    const roomPreference = input.roomPreference || "基础房型（同床型对齐）";

    const params = new URLSearchParams({
      engine: "google_hotels",
      q: `${input.hotelName} ${input.city}`,
      check_in_date: checkIn,
      check_out_date: checkOut,
      adults: String(adults),
      currency: "USD",
      api_key: apiKey,
    });

    const res = await fetch(`https://serpapi.com/search.json?${params.toString()}`, {
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      return {
        summaryText: `SerpApi 返回状态 ${res.status}。`,
        signals: [],
        evidenceLevel: "live_api",
        authState: "api_authenticated",
      };
    }

    const data = (await res.json()) as {
      name?: string;
      address?: string;
      gps_coordinates?: { latitude?: number; longitude?: number };
      overall_rating?: number;
      reviews?: number;
      link?: string;
      prices?: Array<{
        source?: string;
        link?: string;
        official?: boolean;
        rate_per_night?: { extracted_lowest?: number };
        total_rate?: { extracted_lowest?: number };
        free_cancellation?: boolean;
        remarks?: string[];
      }>;
      featured_prices?: Array<{
        source?: string;
        link?: string;
        official?: boolean;
        rate_per_night?: { extracted_lowest?: number };
        total_rate?: { extracted_lowest?: number };
        free_cancellation?: boolean;
        remarks?: string[];
      }>;
    };

    const rawPrices = [...(data.featured_prices || []), ...(data.prices || [])];
    if (rawPrices.length === 0) {
      return {
        summaryText: "SerpApi 未返回报价列表，尝试降级。",
        signals: [],
        evidenceLevel: "live_api",
        authState: "api_authenticated",
      };
    }

    const seen = new Set<string>();
    const refundable: HotelChannelQuote[] = [];
    const nonRefundable: HotelChannelQuote[] = [];

    for (const p of rawPrices) {
      const source = p.source || "Channel";
      const total =
        p.total_rate?.extracted_lowest ??
        (p.rate_per_night?.extracted_lowest
          ? p.rate_per_night.extracted_lowest * nights
          : undefined);
      const key = `${source}_${p.free_cancellation ? "ref" : "nr"}`;
      if (seen.has(key) || !total) continue;
      seen.add(key);

      const perNight = Math.round(total / nights);
      const quote: HotelChannelQuote = {
        channel: source,
        channelType: p.official
          ? "official"
          : source.toLowerCase().includes("google")
          ? "aggregator"
          : "ota",
        roomName: roomPreference,
        cancellationPolicy: p.free_cancellation ? "refundable" : "non_refundable",
        totalPrice: Math.round(total),
        perNightPrice: perNight,
        currency: "USD",
        priceLabel: `$${Math.round(total)} 总价 ($${perNight}/晚)`,
        perkNote: p.official
          ? "官网直订 · 享会籍 SNP/积分与权益"
          : (p.remarks || []).join(" · ") || (p.free_cancellation ? "可免费取消" : "不可退预付"),
        deepLink:
          p.link ||
          `https://www.google.com/travel/hotels?q=${encodeURIComponent(
            `${input.hotelName} ${input.city}`
          )}`,
        authState: "guest_public",
      };

      if (p.free_cancellation) refundable.push(quote);
      else nonRefundable.push(quote);
    }

    refundable.sort((a, b) => (a.totalPrice ?? Infinity) - (b.totalPrice ?? Infinity));
    nonRefundable.sort((a, b) => (a.totalPrice ?? Infinity) - (b.totalPrice ?? Infinity));
    if (refundable[0]) refundable[0].isLowest = true;
    if (nonRefundable[0]) nonRefundable[0].isLowest = true;

    const rateGroups: HotelRateGroup[] = [];
    if (refundable.length > 0) {
      rateGroups.push({
        policyType: "refundable",
        title: "可免费取消（Flexible Rate）",
        subtitle: "同房型按整单含税总价对齐 · 推荐默认基准",
        quotes: refundable,
      });
    }
    if (nonRefundable.length > 0) {
      rateGroups.push({
        policyType: "non_refundable",
        title: "不可退预付（Prepay / Non-Refundable）",
        subtitle: "仅当比可退低 >12% 且行程铁定不改时考虑",
        quotes: nonRefundable,
      });
    }

    const geo = await geocodeFn(`${input.hotelName} ${input.city}`);
    const lat = data.gps_coordinates?.latitude ?? geo?.lat;
    const lng = data.gps_coordinates?.longitude ?? geo?.lng;
    const name = data.name || input.hotelName;
    const profileText = ctx.readTasteProfile ? ctx.readTasteProfile() : "";

    const card: HotelAccCard = {
      cardType: "hotel_acc",
      id: makeId("hotel"),
      hotel: {
        name,
        city: input.city,
        address: data.address || geo?.label || input.city,
        neighborhood: input.city,
        lat,
        lng,
        rating: data.overall_rating,
        reviewCount: data.reviews,
        website: data.link,
        appleMapsUrl:
          lat !== undefined && lng !== undefined ? buildAppleMapsUrl(name, lat, lng) : undefined,
        googleMapsUrl:
          lat !== undefined && lng !== undefined ? buildGoogleMapsUrl(name, lat, lng) : undefined,
      },
      checkIn,
      checkOut,
      nights,
      adults,
      roomPreference,
      providerId: "olsa.commerce.hotel-serpapi",
      priceMode: "live_api",
      priceModeLabel: "SerpApi Google Hotels 实时多渠道总价",
      authState: "guest_public",
      authStateLabel: "公开游客价（API 实时报价）",
      rateGroups,
      loyaltyNote: extractLoyaltyNote(profileText),
      replacePrevious: input.replacePrevious,
    };

    return {
      card,
      summaryText: `${name} (${checkIn}–${checkOut}, ${nights}晚, ${adults}人) 已通过 SerpApi 拉取 ${
        refundable.length + nonRefundable.length
      } 条实时报价（公开游客价口径）。`,
      signals: ["live_hotel_rates", "refundable_policy", "multi_ota_compare"],
      evidenceLevel: "live_api",
      authState: "guest_public",
    };
  },
};
