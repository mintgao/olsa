import { execFile } from "node:child_process";
import fs from "node:fs";
import { promisify } from "node:util";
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
  decodeHtmlEntities,
  getFutureDateStrings,
  makeId,
} from "./shared/geo-utils";
import {
  buildHotelQueryVariants,
  extractLoyaltyNote,
  isMatchingHotelEntity,
  safeGeoHotelAddress,
} from "./shared/hotel-utils";

const execFileAsync = promisify(execFile);
const CHROME_MAC_BIN = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

function encodeVarint(n: number): Buffer {
  const out: number[] = [];
  let v = n >>> 0;
  while (v > 127) {
    out.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  out.push(v);
  return Buffer.from(out);
}

function encodeDateMsg(y: number, m: number, d: number): Buffer {
  return Buffer.concat([
    Buffer.from([0x08]),
    encodeVarint(y),
    Buffer.from([0x10]),
    encodeVarint(m),
    Buffer.from([0x18]),
    encodeVarint(d),
  ]);
}

function buildGoogleHotelsTs(
  checkIn: string,
  checkOut: string,
  nights: number,
  currency = "CNY"
): string {
  const [y1, m1, d1] = checkIn.split("-").map(Number);
  const [y2, m2, d2] = checkOut.split("-").map(Number);
  const ci = encodeDateMsg(y1, m1, d1);
  const co = encodeDateMsg(y2, m2, d2);
  const rangeMsg = Buffer.concat([
    Buffer.from([0x0a, ci.length]),
    ci,
    Buffer.from([0x12, co.length]),
    co,
  ]);
  const stayInner = Buffer.concat([
    Buffer.from([0x12, rangeMsg.length]),
    rangeMsg,
    Buffer.from([0x18]),
    encodeVarint(Math.max(1, nights)),
    Buffer.from([0x32, 0x02, 0x08, 0x00]),
  ]);
  const stayWrap = Buffer.concat([Buffer.from([0x12, stayInner.length]), stayInner]);
  const cb = Buffer.from(currency, "ascii");
  const cw = Buffer.concat([Buffer.from([0x0a, cb.length + 2, 0x3a, cb.length]), cb]);
  return Buffer.concat([
    Buffer.from([0x08, 0x00, 0x1a, stayWrap.length]),
    stayWrap,
    Buffer.from([0x2a, cw.length]),
    cw,
  ])
    .toString("base64")
    .replace(/=+$/, "");
}

async function dumpDomWithLocalChrome(url: string): Promise<string | null> {
  if (!fs.existsSync(CHROME_MAC_BIN)) return null;
  try {
    const { stdout } = await execFileAsync(
      CHROME_MAC_BIN,
      [
        "--headless=new",
        "--disable-gpu",
        "--virtual-time-budget=5500",
        "--dump-dom",
        url,
      ],
      {
        timeout: 15000,
        maxBuffer: 25 * 1024 * 1024,
      }
    );
    if (!stdout || stdout.length < 5000) return null;
    if (/(sorry\/index|unusual traffic|g-recaptcha)/i.test(stdout)) return null;
    return stdout;
  } catch {
    return null;
  }
}

function extractMatchingQsToken(
  html: string,
  requestedName: string,
  city: string
): string | null {
  const seen = new Set<string>();
  const anchorMatches = [
    ...html.matchAll(
      /<a[^>]+href="([^"]*qs=([A-Za-z0-9_-]{20,})[^"]*)"([^>]*)>([\s\S]*?)<\/a>/gi
    ),
  ];
  for (const m of anchorMatches) {
    const qs = m[2];
    if (seen.has(qs)) continue;
    seen.add(qs);
    const aria = (m[3] || "").match(/aria-label="([^"]+)"/i)?.[1] || "";
    if (isMatchingHotelEntity(requestedName, `${aria} ${m[4]}`, city)) {
      return qs;
    }
  }

  const qsMatches = [...html.matchAll(/qs=([A-Za-z0-9_-]{20,})/g)];
  for (const m of qsMatches) {
    const qs = m[1];
    if (seen.has(qs)) continue;
    seen.add(qs);
    const idx = m.index ?? 0;
    const windowText = html.slice(
      Math.max(0, idx - 250),
      Math.min(html.length, idx + 400)
    );
    const ariaMatches = [...windowText.matchAll(/aria-label="([^"]+)"/gi)]
      .map((a) => a[1])
      .join(" ");
    const candidate = ariaMatches || windowText.replace(/<[^>]+>/g, " ");
    if (isMatchingHotelEntity(requestedName, candidate, city)) {
      return qs;
    }
  }
  return null;
}

function parseGoogleHotelsDom(
  html: string,
  nights: number,
  roomPreference: string
): {
  quotes: HotelChannelQuote[];
  priceInsight?: string;
  canonicalHotelName?: string;
  headerText?: string;
} {
  const idxFeatured = html.indexOf("精选选项");
  const idxAll = html.indexOf("所有选项");
  const startCandidates = [idxFeatured, idxAll].filter((i) => i !== -1);
  if (startCandidates.length === 0) return { quotes: [] };

  const startIdx = Math.min(...startCandidates);
  let endIdx = html.indexOf("跟踪此酒店", startIdx);
  if (endIdx === -1) endIdx = startIdx + 260000;
  const section = html.slice(startIdx, endIdx);

  const insightMatch = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .match(/这家酒店在您所选的日期的价格通常为[^。！？\n]{4,60}/);
  const priceInsight = insightMatch ? insightMatch[0].trim() : undefined;

  const canonicalMatch = html.match(/<title>([^<]+?)\s*-\s*Google\s*酒店/i);
  const canonicalHotelName = canonicalMatch
    ? decodeHtmlEntities(canonicalMatch[1])
    : undefined;
  const h1Match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const h1Text = h1Match ? decodeHtmlEntities(h1Match[1]) : undefined;
  const headerText = [canonicalHotelName, h1Text].filter(Boolean).join(" ").trim() || undefined;

  const anchorMatches = [...section.matchAll(/<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)];
  const rawQuotes: HotelChannelQuote[] = [];
  const seen = new Set<string>();

  for (const m of anchorMatches) {
    const rawHref = m[1].replace(/&amp;/g, "&");
    if (
      !rawHref.startsWith("/aclk") &&
      !rawHref.startsWith("./aclk") &&
      !rawHref.startsWith("/travel/lodging/clk") &&
      !rawHref.startsWith("./travel/lodging/clk") &&
      !rawHref.startsWith("/travel/clk") &&
      !rawHref.startsWith("https://")
    ) {
      continue;
    }

    const tokens = m[2]
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, "\n")
      .split("\n")
      .map((s) =>
        s
          .replace(/&nbsp;/g, " ")
          .replace(/&amp;/g, "&")
          .replace(/&#39;/g, "'")
          .trim()
      )
      .filter(
        (s) =>
          s &&
          s !== "·" &&
          s !== "," &&
          s !== "访问网站" &&
          s !== "每晚总价" &&
          s !== "每晚价格（含税费及其他费用）" &&
          s !== "住宿总价（含税费及其他费用）"
      );

    if (tokens.length === 0) continue;
    const joinedTokens = tokens.join(" ");
    if (/\d\.\d\s*\/\s*5/.test(joinedTokens) || /\d\s*星级酒店/.test(joinedTokens)) {
      continue;
    }

    const pricePairs: Array<{ sym: string; val: number }> = [];
    for (const t of tokens) {
      for (const pm of t.matchAll(/(CN¥|JP¥|HK\$|US\$|¥|\$)\s*([0-9,]+)/g)) {
        const val = Number(pm[2].replace(/,/g, ""));
        if (Number.isFinite(val) && val > 0) pricePairs.push({ sym: pm[1], val });
      }
    }
    if (pricePairs.length === 0) continue;

    const channel = tokens[0];
    if (!channel || /^(CN¥|JP¥|HK\$|US\$|¥|\$|每晚|查看|收起|精选选项|所有选项)/.test(channel)) {
      continue;
    }

    const isOfficial = tokens.some((t) => t.includes("官方网站") || t.includes("官网"));
    if (
      !isOfficial &&
      !channel.includes(".") &&
      (/^(双人间|单人间|三人间|标准间|大床房|双床房|豪华房|行政房|套房|家庭房|客房)$/i.test(channel) ||
        /\b(double|twin|king|queen|standard|deluxe|suite)\s+room\b/i.test(channel))
    ) {
      continue;
    }

    const freeCancelText = tokens.find((t) => t.includes("免费取消"));
    const breakfastIncluded = tokens.some(
      (t) => (t.includes("早餐") || t.includes("含早")) && !t.includes("不含早")
    );
    const perks = tokens
      .slice(1)
      .filter(
        (t) =>
          !/(CN¥|JP¥|HK\$|US\$|¥|\$|官方网站|免费成为会员|通过住宿订单|会员价省更多|会员神秘)/.test(t)
      )
      .map((t) => t.replace(/^[·•|,，\-\s]+|[·•|,，\-\s]+$/g, "").trim())
      .filter(Boolean)
      .slice(0, 3)
      .join(" · ");

    const nums = pricePairs.map((p) => p.val);
    const minP = Math.min(...nums);
    const maxP = Math.max(...nums);
    const symRaw = pricePairs[0].sym;
    const sym = symRaw.includes("$") ? "$" : symRaw.includes("JP") ? "JP¥" : "¥";
    const currencyCode = sym === "$" ? "USD" : sym === "JP¥" ? "JPY" : "CNY";

    const totalPrice =
      nights > 1 && maxP >= minP * 1.35 ? Math.round(maxP) : Math.round(minP * nights);
    const perNightPrice = Math.round(totalPrice / Math.max(1, nights));

    const dedupeKey = `${channel.toLowerCase()}_${Boolean(freeCancelText)}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const deepLink = rawHref.startsWith("./")
      ? `https://www.google.com/${rawHref.slice(2)}`
      : rawHref.startsWith("/")
      ? `https://www.google.com${rawHref}`
      : rawHref;

    rawQuotes.push({
      channel,
      channelType: isOfficial ? "official" : "ota",
      roomName: roomPreference,
      cancellationPolicy: freeCancelText ? "refundable" : "verify_live",
      breakfastIncluded: breakfastIncluded || undefined,
      totalPrice,
      perNightPrice,
      currency: currencyCode,
      priceLabel: `${sym}${totalPrice.toLocaleString()} 总价（${sym}${perNightPrice.toLocaleString()}/晚 · 含税）`,
      perkNote: [
        isOfficial ? "官网直订 · 享会籍 SNP/积分与权益" : null,
        perks || (freeCancelText ? freeCancelText : "含税实时报价，点开核房型与退改条款"),
      ]
        .filter(Boolean)
        .join(" · "),
      deepLink,
      authState: "guest_public",
    });
  }

  rawQuotes.sort((a, b) => (a.totalPrice ?? Infinity) - (b.totalPrice ?? Infinity));
  if (rawQuotes[0]) rawQuotes[0].isLowest = true;

  return { quotes: rawQuotes, priceInsight, canonicalHotelName, headerText };
}

export const hotelGoogleLocalPlugin: HotelCommercePlugin = {
  manifest: {
    id: "olsa.commerce.hotel-google-local",
    name: "本机实时酒店比价（Google Hotels）",
    shortName: "本机实时比价",
    version: "0.1.0",
    slot: "commerce.hotel",
    tier: "enhanced",
    regions: ["GLOBAL", "CN", "JP", "US", "EU"],
    authMode: "browser_session",
    priority: 45,
    providesSignals: ["live_hotel_rates", "refundable_policy", "multi_ota_compare"],
    description: "通过本机 Chrome 无头抓取 Google Hotels 实时含税总价（带实体防串台校验与最低可退识别），全程免第三方收费 API。",
    upgradePitch: "启用本机实时酒店比价后，无需付费 Key 即可同屏算出官网与各 OTA 含税实时总价与最低可退渠道。",
    configFields: [
      {
        key: "currency",
        label: "默认结算币种",
        type: "select",
        options: [
          { value: "CNY", label: "CNY (人民币 ¥)" },
          { value: "USD", label: "USD (美元 $)" },
          { value: "JPY", label: "JPY (日元 JP¥)" },
        ],
        helpText: "控制实时比价拉取的币种口径。",
      },
    ],
    defaultEnabled: true,
  },

  isReady() {
    return fs.existsSync(CHROME_MAC_BIN);
  },

  getAuthState() {
    return fs.existsSync(CHROME_MAC_BIN) ? "guest_public" : "unconfigured";
  },

  async compareHotel(input, ctx, geocodeFn) {
    const defaults = getFutureDateStrings(14, 2);
    const checkIn = input.checkIn || defaults.checkIn;
    const checkOut = input.checkOut || defaults.checkOut;
    const nights = daysBetween(checkIn, checkOut);
    const adults = Math.max(1, input.adults ?? 2);
    const roomPreference = input.roomPreference || "基础房型（同床型对齐）";
    const currency = ctx.settings.currency || "CNY";

    const queryVariants = buildHotelQueryVariants(input.hotelName, input.city);
    const ts = buildGoogleHotelsTs(checkIn, checkOut, nights, currency);
    let sawAnyHtml = false;
    let lastMismatchEntity: string | undefined;

    for (const fullQuery of queryVariants) {
      const url1 = `https://www.google.com/travel/hotels?q=${encodeURIComponent(
        fullQuery
      )}&hl=zh-CN&ts=${encodeURIComponent(ts)}`;

      const html = await dumpDomWithLocalChrome(url1);
      if (!html) continue;
      sawAnyHtml = true;

      let parsed = parseGoogleHotelsDom(html, nights, roomPreference);
      if (parsed.quotes.length === 0) {
        const qs = extractMatchingQsToken(html, input.hotelName, input.city);
        if (qs) {
          const url2 = `https://www.google.com/travel/search?q=${encodeURIComponent(
            fullQuery
          )}&qs=${encodeURIComponent(qs)}&hl=zh-CN&ts=${encodeURIComponent(ts)}&ap=ugEGcHJpY2Vz`;
          const html2 = await dumpDomWithLocalChrome(url2);
          if (html2) parsed = parseGoogleHotelsDom(html2, nights, roomPreference);
        }
      }

      if (parsed.quotes.length === 0) continue;

      const headerToCheck = parsed.headerText || parsed.canonicalHotelName || "";
      const matched =
        !headerToCheck ||
        isMatchingHotelEntity(input.hotelName, headerToCheck, input.city) ||
        isMatchingHotelEntity(fullQuery, headerToCheck, input.city);

      if (!matched) {
        lastMismatchEntity = parsed.canonicalHotelName || headerToCheck;
        continue;
      }

      const refundable = parsed.quotes.filter((q) => q.cancellationPolicy === "refundable");
      const others = parsed.quotes.filter((q) => q.cancellationPolicy !== "refundable");
      if (refundable.length > 0 && !refundable.some((q) => q.isLowest)) {
        refundable[0].isLowestRefundable = true;
      }

      const rateGroups: HotelRateGroup[] = [];
      if (refundable.length > 0 && others.length > 0) {
        rateGroups.push({
          policyType: "refundable",
          title: "已标可免费取消渠道（含税整单总价）",
          subtitle: `${checkIn} → ${checkOut}（${nights} 晚）· 按总价从低到高排序`,
          quotes: refundable,
        });
        rateGroups.push({
          policyType: "non_refundable",
          title: "其他实时渠道报价（含官网 / 需点开核退改条款）",
          subtitle: "同日期含税总价 · 若官网价差 <5% 通常直订保会籍更值",
          quotes: others,
        });
      } else {
        rateGroups.push({
          policyType: refundable.length > 0 ? "refundable" : "non_refundable",
          title: `实时多渠道含税总价对比（共 ${parsed.quotes.length} 家）`,
          subtitle: `${checkIn} → ${checkOut}（${nights} 晚）· 按总价从低到高排序`,
          quotes: parsed.quotes,
        });
      }

      const profileText = ctx.readTasteProfile ? ctx.readTasteProfile() : "";
      let dynamicLoyaltyNote = extractLoyaltyNote(profileText);
      const lowest = parsed.quotes[0];
      const official = parsed.quotes.find((q) => q.channelType === "official");
      if (official && lowest && official.totalPrice && lowest.totalPrice) {
        const diff = official.totalPrice - lowest.totalPrice;
        const pct = Math.round((diff / lowest.totalPrice) * 1000) / 10;
        const sym = lowest.currency === "USD" ? "$" : lowest.currency === "JPY" ? "JP¥" : "¥";
        if (diff <= 0) {
          dynamicLoyaltyNote = `结论直给：官网直订（${official.channel}）已经是全场最低价（${sym}${official.totalPrice.toLocaleString()}），直订拿会籍积分最划算！`;
        } else {
          dynamicLoyaltyNote = `官网价差实算：官网（${official.channel} ${sym}${official.totalPrice.toLocaleString()}）比全场最低（${lowest.channel} ${sym}${lowest.totalPrice.toLocaleString()}）贵 ${sym}${diff.toLocaleString()}（+${pct}%）。${
            pct <= 5
              ? "价差 ≤5%，若有会籍建议官网直订保 SNP/早饭/升房。"
              : "价差 >5%，无刚需会籍可优先看最低价或最低可退渠道。"
          }`;
        }
      }

      const displayName = parsed.canonicalHotelName || input.hotelName;
      const geo = await geocodeFn(queryVariants[0] || displayName);

      const card: HotelAccCard = {
        cardType: "hotel_acc",
        id: makeId("hotel"),
        hotel: {
          name: displayName,
          city: input.city,
          address: safeGeoHotelAddress(displayName, input.city, geo),
          neighborhood: input.city,
          lat: geo?.lat,
          lng: geo?.lng,
          appleMapsUrl: geo ? buildAppleMapsUrl(displayName, geo.lat, geo.lng) : undefined,
          googleMapsUrl: geo ? buildGoogleMapsUrl(displayName, geo.lat, geo.lng) : undefined,
        },
        checkIn,
        checkOut,
        nights,
        adults,
        roomPreference,
        providerId: "olsa.commerce.hotel-google-local",
        priceMode: "local_browser_live",
        priceModeLabel: "本机实时抓取 Google Hotels 多渠道含税实价",
        authState: "guest_public",
        authStateLabel: "公开游客价（未计入已登录会员价）",
        priceInsight: parsed.priceInsight,
        rateGroups,
        loyaltyNote: dynamicLoyaltyNote,
        replacePrevious: input.replacePrevious,
      };

      const summaryLines = parsed.quotes
        .map(
          (q, i) =>
            `${i + 1}. ${q.channel}${q.channelType === "official" ? " [官网]" : ""}：${q.priceLabel}${
              q.cancellationPolicy === "refundable" ? " | 可免费取消" : " | 退改条款待点开复核"
            }${q.perkNote ? ` | ${q.perkNote}` : ""}`
        )
        .join("\n");

      return {
        card,
        summaryText: [
          `已抓取「${displayName}」（${checkIn} → ${checkOut}，${nights} 晚，公开游客价）共 ${parsed.quotes.length} 个实时含税报价：`,
          summaryLines,
          parsed.priceInsight ? `价格水位参考：${parsed.priceInsight}` : "",
          dynamicLoyaltyNote,
        ]
          .filter(Boolean)
          .join("\n"),
        signals: ["live_hotel_rates", "refundable_policy", "multi_ota_compare"],
        evidenceLevel: "verified_scrape",
        authState: "guest_public",
      };
    }

    if (sawAnyHtml) {
      const mismatchNote = lastMismatchEntity
        ? `（搜索结果偏离到了无关酒店「${lastMismatchEntity}」，已自动拦截未出卡）`
        : "";
      return {
        card: undefined,
        summaryText: `未在 Google Hotels 找到与「${input.hotelName}」匹配的酒店${mismatchNote}。该名称可能是音近字误或简称，请先核实准确标准中文/英文名，再设置 replacePrevious: true 重新调用 compare_hotel_prices。`,
        signals: [],
        evidenceLevel: "verified_scrape",
        authState: "guest_public",
        degradedReason: "entity_mismatch",
      };
    }

    return {
      card: undefined,
      summaryText: "本机实时抓取暂不可用，降级尝试下一个酒店比价插件。",
      signals: [],
      evidenceLevel: "deep_link_unverified",
      authState: "unconfigured",
      degradedReason: "chrome_unavailable",
    };
  },
};
