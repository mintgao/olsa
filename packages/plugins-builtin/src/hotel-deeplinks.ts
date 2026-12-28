import type { HotelAccCard, HotelCommercePlugin, HotelRateGroup } from "@olsa/core";
import {
  buildAppleMapsUrl,
  buildGoogleMapsUrl,
  daysBetween,
  getFutureDateStrings,
  makeId,
} from "./shared/geo-utils";
import { buildOtaDeepLinks, extractLoyaltyNote, safeGeoHotelAddress } from "./shared/hotel-utils";

export const hotelDeepLinksPlugin: HotelCommercePlugin = {
  manifest: {
    id: "olsa.commerce.hotel-deeplinks",
    name: "酒店带日期直达验价链接（兜底）",
    shortName: "直达验价链接",
    version: "0.1.0",
    slot: "commerce.hotel",
    tier: "fallback",
    regions: ["GLOBAL", "CN", "JP", "US", "EU"],
    authMode: "zero_key",
    priority: 10,
    providesSignals: ["prefilled_booking_links"],
    description: "零依赖生成官网、Google Hotels 与 4 大主流 OTA 的同日期同人数直达核价入口，支持本机 Chrome 带登录态打开。",
    upgradePitch: "默认免 Key 可用，保证任何环境都能直接跳转验价。",
    defaultEnabled: true,
  },

  isReady() {
    return true;
  },

  getAuthState() {
    return "zero_key";
  },

  async compareHotel(input, ctx, geocodeFn) {
    const defaults = getFutureDateStrings(14, 2);
    const checkIn = input.checkIn || defaults.checkIn;
    const checkOut = input.checkOut || defaults.checkOut;
    const nights = daysBetween(checkIn, checkOut);
    const adults = Math.max(1, input.adults ?? 2);
    const roomPreference = input.roomPreference || "基础房型（同床型对齐）";

    const geo = await geocodeFn(`${input.hotelName} ${input.city}`);
    const links = buildOtaDeepLinks(input.hotelName, input.city, checkIn, checkOut, adults);
    const profileText = ctx.readTasteProfile ? ctx.readTasteProfile() : "";

    const rateGroups: HotelRateGroup[] = [
      {
        policyType: "refundable",
        title: "第一档 · 官方直订 & 全网比价基准（带日期直达）",
        subtitle: `已预填 ${checkIn} → ${checkOut}（${nights} 晚 · ${adults} 成人）`,
        quotes: [
          {
            channel: "Google Hotels 全网聚合",
            channelType: "aggregator",
            roomName: roomPreference,
            cancellationPolicy: "verify_live",
            priceLabel: "点击看实时比价",
            perkNote: "一次性横看官网 + 各大 OTA 实时底价与房型差价",
            deepLink: links.googleHotels,
            isLowest: true,
          },
          {
            channel: "酒店官网直订 (Official)",
            channelType: "official",
            roomName: roomPreference,
            cancellationPolicy: "verify_live",
            priceLabel: "查官网会员价",
            perkNote: "可累计会籍 SNP/积分、升房/延迟退房；登录会员常有专属价",
            deepLink: links.official,
          },
        ],
      },
      {
        policyType: "non_refundable",
        title: "第二档 · 主流 OTA 同条件直达（可切本机 Chrome 登录态）",
        subtitle: "点「Mac Chrome」即可用你本机已登录的会员 Cookie 打开核价",
        quotes: [
          {
            channel: "Booking.com",
            channelType: "ota",
            roomName: roomPreference,
            cancellationPolicy: "verify_live",
            priceLabel: "带日期直达核价",
            perkNote: "留意 Genius 折扣、退改截止时间与结账页税费",
            deepLink: links.booking,
          },
          {
            channel: "Agoda",
            channelType: "ota",
            roomName: roomPreference,
            cancellationPolicy: "verify_live",
            priceLabel: "带日期直达核价",
            perkNote: "部分亚洲/美洲房型有补贴价，务必点到结账页看含税总价",
            deepLink: links.agoda,
          },
          {
            channel: "Expedia",
            channelType: "ota",
            roomName: roomPreference,
            cancellationPolicy: "verify_live",
            priceLabel: "带日期直达核价",
            perkNote: "支持 OneKeyCash 抵扣；注意区分可退与预付条款",
            deepLink: links.expedia,
          },
          {
            channel: "Trip.com",
            channelType: "ota",
            roomName: roomPreference,
            cancellationPolicy: "verify_live",
            priceLabel: "带日期直达核价",
            perkNote: "中文退改条款清晰，适合与英文 OTA 交叉核对",
            deepLink: links.trip,
          },
        ],
      },
    ];

    const card: HotelAccCard = {
      cardType: "hotel_acc",
      id: makeId("hotel"),
      hotel: {
        name: input.hotelName,
        city: input.city,
        address: safeGeoHotelAddress(input.hotelName, input.city, geo),
        neighborhood: input.city,
        lat: geo?.lat,
        lng: geo?.lng,
        appleMapsUrl: geo ? buildAppleMapsUrl(input.hotelName, geo.lat, geo.lng) : undefined,
        googleMapsUrl: geo ? buildGoogleMapsUrl(input.hotelName, geo.lat, geo.lng) : undefined,
      },
      checkIn,
      checkOut,
      nights,
      adults,
      roomPreference,
      providerId: "olsa.commerce.hotel-deeplinks",
      priceMode: "deep_link_verify",
      priceModeLabel: "直达验价模式（未拉取实时报价，严禁编造价格）",
      authState: "zero_key",
      authStateLabel: "免 Key 直达链接",
      rateGroups,
      loyaltyNote: extractLoyaltyNote(profileText),
      replacePrevious: input.replacePrevious,
    };

    return {
      card,
      summaryText: `已生成「${input.hotelName}」(${checkIn}–${checkOut}, ${nights}晚, ${adults}人) 的 6 个带日期直达验价入口。当前为直达模式，未拉取实时报价，请如实引导用户点击验价或启用实时酒店比价插件。`,
      signals: ["prefilled_booking_links"],
      evidenceLevel: "deep_link_unverified",
      authState: "zero_key",
    };
  },
};
