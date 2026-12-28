import { daysBetween, decodeHtmlEntities } from "./geo-utils";

export const COMMON_CITY_TOKENS = [
  "上海", "shanghai",
  "北京", "beijing",
  "东京", "tokyo",
  "大阪", "osaka",
  "京都", "kyoto",
  "香港", "hong kong", "hongkong",
  "澳门", "macau", "macao",
  "台北", "taipei",
  "深圳", "shenzhen",
  "广州", "guangzhou",
  "杭州", "hangzhou",
  "成都", "chengdu",
  "新加坡", "singapore",
  "曼谷", "bangkok",
  "首尔", "seoul",
  "伦敦", "london",
  "纽约", "new york",
  "巴黎", "paris",
];

const GENERIC_HOSPITALITY_WORDS = [
  "大酒店", "酒店", "宾馆", "饭店", "度假村", "中心", "步行街", "国际", "精品", "旗舰", "公寓", "会所", "店",
  "hotels", "hotel", "resorts", "resort", "suites", "suite", "inn", "luxury", "collection", "the", "by", "and",
];

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function normalizeHotelCore(text: string, city: string): {
  raw: string;
  cjkStem: string;
  latinTokens: string[];
} {
  let cleaned = decodeHtmlEntities(text).toLowerCase();
  const cityTokens = [
    city.toLowerCase().trim(),
    ...city.toLowerCase().split(/[\s,，·/|-]+/).filter((t) => t.length >= 2),
    ...COMMON_CITY_TOKENS,
  ].filter(Boolean);

  for (const ct of cityTokens) {
    cleaned = cleaned.replace(new RegExp(escapeRegExp(ct), "gi"), " ");
  }
  for (const w of GENERIC_HOSPITALITY_WORDS) {
    if (/^[a-z]+$/.test(w)) {
      cleaned = cleaned.replace(new RegExp(`\\b${escapeRegExp(w)}\\b`, "gi"), " ");
    } else {
      cleaned = cleaned.replace(new RegExp(escapeRegExp(w), "gi"), " ");
    }
  }

  const cjkStem = (cleaned.match(/[\u4e00-\u9fa5]+/g) || []).join("");
  const latinTokens = (cleaned.match(/[a-z0-9]+/g) || []).filter((t) => t.length >= 3);
  return { raw: cleaned.replace(/\s+/g, " ").trim(), cjkStem, latinTokens };
}

export function isMatchingHotelEntity(
  requestedName: string,
  candidateText: string,
  city: string
): boolean {
  const cand = normalizeHotelCore(candidateText, city);
  if (!cand.cjkStem && cand.latinTokens.length === 0) return false;

  const req = normalizeHotelCore(requestedName, city);
  if (!req.cjkStem && req.latinTokens.length === 0) {
    return candidateText.toLowerCase().includes(requestedName.trim().toLowerCase());
  }

  const candLatinJoined = cand.latinTokens.join(" ");
  if (req.latinTokens.length > 0) {
    const minLen = req.latinTokens.every((t) => t.length <= 3) ? 3 : 4;
    for (const tok of req.latinTokens) {
      if (tok.length >= minLen) {
        if (cand.latinTokens.includes(tok) || candLatinJoined.includes(tok)) {
          return true;
        }
      }
    }
  }

  if (req.cjkStem.length > 0 && cand.cjkStem.length > 0) {
    if (req.cjkStem.length <= 2) {
      if (cand.cjkStem.includes(req.cjkStem)) return true;
    } else {
      for (let i = 0; i <= req.cjkStem.length - 2; i++) {
        const bg = req.cjkStem.slice(i, i + 2);
        if (cand.cjkStem.includes(bg)) return true;
      }
    }
  }

  return false;
}

export function buildHotelQueryVariants(hotelName: string, city: string): string[] {
  const trimmedName = hotelName.trim();
  const trimmedCity = city.trim();
  const variants: string[] = [];

  const withCityIfNeeded = (namePart: string) => {
    const np = namePart.trim();
    if (!np) return "";
    if (!trimmedCity) return np;
    const lowN = np.toLowerCase();
    const lowC = trimmedCity.toLowerCase();
    if (lowN.includes(lowC)) return np;
    const cityAliases = COMMON_CITY_TOKENS.filter((t) => lowC.includes(t));
    if (cityAliases.some((a) => lowN.includes(a))) return np;
    return `${np} ${trimmedCity}`.trim();
  };

  variants.push(withCityIfNeeded(trimmedName));

  const hasCjk = /[\u4e00-\u9fa5]/.test(trimmedName);
  const hasLatin = /[A-Za-z]{3,}/.test(trimmedName);
  if (hasCjk && hasLatin) {
    const englishOnly = trimmedName
      .replace(/[\u4e00-\u9fa5]+/g, " ")
      .replace(/[()（）·•,，]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    const cjkOnly = trimmedName
      .replace(/[A-Za-z0-9'&.-]+/g, " ")
      .replace(/[()（）·•,，]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (englishOnly.length >= 4) variants.push(withCityIfNeeded(englishOnly));
    if (cjkOnly.length >= 2) variants.push(withCityIfNeeded(cjkOnly));
  }

  return Array.from(new Set(variants.filter(Boolean)));
}

export function extractLoyaltyNote(profileText: string): string {
  const loyaltyLine = profileText
    .split("\n")
    .find((line) => line.includes("会籍与积分"))
    ?.replace(/^-\s*/, "");
  return loyaltyLine && !loyaltyLine.includes("待填")
    ? `个人档案提醒：${loyaltyLine}。若 OTA 与官网价差 <5%，优先官网直订保 SNP 与升房。`
    : "比价原则：把「可免费取消」和「不可退预付」分开对齐；若你有该集团会籍，官网价差 <5% 时通常直订更划算。";
}

export function safeGeoHotelAddress(
  displayName: string,
  city: string,
  geo?: { label: string; city?: string } | null
): string {
  if (!geo?.label) return geo?.city || city;
  const parts = geo.label.split(/\s*·\s*/).filter(Boolean);
  const lastSeg = parts[parts.length - 1] || geo.label;
  if (isMatchingHotelEntity(displayName, geo.label, city)) {
    return geo.label;
  }
  const looksLikeThirdPartyVenue =
    /(store|mall|plaza|tower|station|airport|park|museum|square|department|center|centre|广场|大厦|百货|中心|地铁站|站|公园|博物馆)/i.test(
      lastSeg
    );
  if (looksLikeThirdPartyVenue) {
    return geo.city || city;
  }
  return parts.length >= 2 ? parts.slice(0, 2).join(" · ") : geo.city || city;
}

export function buildOtaDeepLinks(
  hotelName: string,
  city: string,
  checkIn: string,
  checkOut: string,
  adults: number,
  officialWebsite?: string
) {
  const fullQuery = `${hotelName} ${city}`;
  return {
    official:
      officialWebsite ||
      `https://www.google.com/search?q=${encodeURIComponent(fullQuery + " official site book")}`,
    googleHotels: `https://www.google.com/travel/hotels?q=${encodeURIComponent(
      fullQuery
    )}&dates=${checkIn}_to_${checkOut}&adults=${adults}`,
    booking: `https://www.booking.com/searchresults.html?ss=${encodeURIComponent(
      fullQuery
    )}&checkin=${checkIn}&checkout=${checkOut}&group_adults=${adults}&no_rooms=1`,
    agoda: `https://www.agoda.com/search?textToSearch=${encodeURIComponent(
      fullQuery
    )}&checkIn=${checkIn}&los=${daysBetween(checkIn, checkOut)}&rooms=1&adults=${adults}`,
    expedia: `https://www.expedia.com/Hotel-Search?destination=${encodeURIComponent(
      fullQuery
    )}&startDate=${checkIn}&endDate=${checkOut}&adults=${adults}&rooms=1`,
    trip: `https://www.trip.com/hotels/list?keyword=${encodeURIComponent(
      fullQuery
    )}&checkIn=${checkIn}&checkOut=${checkOut}&adult=${adults}&room=1`,
  };
}
