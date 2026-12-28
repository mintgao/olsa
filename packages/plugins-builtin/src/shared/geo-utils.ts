export const USER_AGENT = "OLSA/0.1 (Open Local Service Agent)";

export function haversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function isLikelyChinaCoord(lat: number, lng: number): boolean {
  return lat >= 18 && lat <= 54 && lng >= 73 && lng <= 135;
}

function transformLat(x: number, y: number): number {
  let ret =
    -100.0 +
    2.0 * x +
    3.0 * y +
    0.2 * y * y +
    0.1 * x * y +
    0.2 * Math.sqrt(Math.abs(x));
  ret +=
    ((20.0 * Math.sin(6.0 * x * Math.PI) + 20.0 * Math.sin(2.0 * x * Math.PI)) * 2.0) / 3.0;
  ret +=
    ((20.0 * Math.sin(y * Math.PI) + 40.0 * Math.sin((y / 3.0) * Math.PI)) * 2.0) / 3.0;
  ret +=
    ((160.0 * Math.sin((y / 12.0) * Math.PI) + 320 * Math.sin((y * Math.PI) / 30.0)) * 2.0) /
    3.0;
  return ret;
}

function transformLng(x: number, y: number): number {
  let ret =
    300.0 +
    x +
    2.0 * y +
    0.1 * x * x +
    0.1 * x * y +
    0.1 * Math.sqrt(Math.abs(x));
  ret +=
    ((20.0 * Math.sin(6.0 * x * Math.PI) + 20.0 * Math.sin(2.0 * x * Math.PI)) * 2.0) / 3.0;
  ret +=
    ((20.0 * Math.sin(x * Math.PI) + 40.0 * Math.sin((x / 3.0) * Math.PI)) * 2.0) / 3.0;
  ret +=
    ((150.0 * Math.sin((x / 12.0) * Math.PI) + 300.0 * Math.sin((x / 30.0) * Math.PI)) * 2.0) /
    3.0;
  return ret;
}

/** Convert GCJ-02 (Amap) coordinates to WGS-84 for accurate MapLibre rendering */
export function gcj02ToWgs84(lng: number, lat: number): { lat: number; lng: number } {
  if (!isLikelyChinaCoord(lat, lng)) return { lat, lng };
  const a = 6378245.0;
  const ee = 0.00669342162296594323;
  let dLat = transformLat(lng - 105.0, lat - 35.0);
  let dLng = transformLng(lng - 105.0, lat - 35.0);
  const radLat = (lat / 180.0) * Math.PI;
  let magic = Math.sin(radLat);
  magic = 1 - ee * magic * magic;
  const sqrtMagic = Math.sqrt(magic);
  dLat = (dLat * 180.0) / (((a * (1 - ee)) / (magic * sqrtMagic)) * Math.PI);
  dLng = (dLng * 180.0) / ((a / sqrtMagic) * Math.cos(radLat) * Math.PI);
  const mgLat = lat + dLat;
  const mgLng = lng + dLng;
  return { lat: lat * 2 - mgLat, lng: lng * 2 - mgLng };
}

export function buildAppleMapsUrl(
  name: string,
  lat: number,
  lng: number,
  address?: string,
  city?: string
): string {
  const q = address ? `${name} ${address} ${city || ""}`.trim() : name;
  return `https://maps.apple.com/?q=${encodeURIComponent(q)}&ll=${lat.toFixed(6)},${lng.toFixed(6)}`;
}

export function buildGoogleMapsUrl(
  name: string,
  lat: number,
  lng: number,
  address?: string,
  city?: string
): string {
  const q = address
    ? `${name} ${address} ${city || ""}`.trim()
    : `${name} ${lat.toFixed(6)},${lng.toFixed(6)}`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
}

export function categoryLabel(raw?: string): string {
  const s = (raw || "").toLowerCase();
  if (s.includes("restaurant") || s.includes("bistro") || s.includes("food") || s.includes("餐饮")) return "餐厅";
  if (s.includes("cafe") || s.includes("coffee") || s.includes("咖啡")) return "咖啡";
  if (s.includes("bar") || s.includes("pub") || s.includes("club") || s.includes("酒吧")) return "酒吧";
  if (s.includes("hotel") || s.includes("guest_house") || s.includes("lodging") || s.includes("酒店")) return "酒店";
  if (s.includes("museum") || s.includes("gallery") || s.includes("博物") || s.includes("美术")) return "展览";
  if (s.includes("attraction") || s.includes("viewpoint") || s.includes("park") || s.includes("景点")) return "地标";
  return raw || "地点";
}

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function stripDdgRedirect(href: string): string {
  try {
    if (href.startsWith("//")) href = `https:${href}`;
    const u = new URL(href);
    const uddg = u.searchParams.get("uddg");
    if (uddg) return decodeURIComponent(uddg);
    return href;
  } catch {
    return href;
  }
}

export function mapWeatherCode(code: number): {
  condition: string;
  icon: "sun" | "cloud" | "rain" | "snow" | "storm";
} {
  if (code === 0) return { condition: "晴朗", icon: "sun" };
  if (code <= 3) return { condition: "多云", icon: "cloud" };
  if (code <= 48) return { condition: "有雾", icon: "cloud" };
  if (code <= 67) return { condition: "有雨", icon: "rain" };
  if (code <= 77) return { condition: "降雪", icon: "snow" };
  if (code <= 82) return { condition: "阵雨", icon: "rain" };
  if (code <= 86) return { condition: "阵雪", icon: "snow" };
  return { condition: "雷暴", icon: "storm" };
}

export function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function getFutureDateStrings(offsetDays = 14, nights = 2): {
  checkIn: string;
  checkOut: string;
} {
  const fmt = (d: Date) => d.toISOString().slice(0, 10);
  const start = new Date();
  start.setDate(start.getDate() + offsetDays);
  const end = new Date(start);
  end.setDate(end.getDate() + nights);
  return { checkIn: fmt(start), checkOut: fmt(end) };
}

export function daysBetween(startStr: string, endStr: string): number {
  const a = new Date(startStr).getTime();
  const b = new Date(endStr).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) return 1;
  return Math.max(1, Math.round((b - a) / 86400000));
}

export async function geocodeOpenSource(
  query: string,
  bias?: { lat: number; lng: number }
): Promise<{ lat: number; lng: number; label: string; city?: string } | null> {
  const trimmed = query.trim();
  if (!trimmed) return null;

  try {
    const params = new URLSearchParams({ q: trimmed, limit: "1" });
    if (bias) {
      params.set("lat", String(bias.lat));
      params.set("lon", String(bias.lng));
    }
    const res = await fetch(`https://photon.komoot.io/api/?${params.toString()}`, {
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "application/json",
        "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
      },
      signal: AbortSignal.timeout(7000),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        features?: Array<{
          geometry?: { coordinates?: [number, number] };
          properties?: {
            name?: string;
            city?: string;
            district?: string;
            state?: string;
          };
        }>;
      };
      const feat = data.features?.[0];
      const coords = feat?.geometry?.coordinates;
      if (coords && Number.isFinite(coords[0]) && Number.isFinite(coords[1])) {
        const p = feat?.properties || {};
        const label =
          [p.city || p.state, p.district, p.name].filter(Boolean).slice(0, 3).join(" · ") ||
          trimmed;
        return { lat: coords[1], lng: coords[0], label, city: p.city || p.state };
      }
    }
  } catch {
    // fallback to Nominatim
  }

  try {
    const params = new URLSearchParams({
      q: trimmed,
      format: "json",
      limit: "1",
      "accept-language": "zh-CN,zh;q=0.9,en;q=0.8",
    });
    const res = await fetch(
      `https://nominatim.openstreetmap.org/search?${params.toString()}`,
      {
        headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
        signal: AbortSignal.timeout(7000),
      }
    );
    if (res.ok) {
      const items = (await res.json()) as Array<{
        lat: string;
        lon: string;
        display_name: string;
      }>;
      if (items[0]) {
        return {
          lat: parseFloat(items[0].lat),
          lng: parseFloat(items[0].lon),
          label: items[0].display_name.split(",").slice(0, 2).join(" · "),
        };
      }
    }
  } catch {
    // ignore
  }

  return null;
}

export async function reverseGeocodeOpenSource(
  lat: number,
  lng: number,
  amapApiKey?: string
): Promise<string> {
  if (amapApiKey && isLikelyChinaCoord(lat, lng)) {
    try {
      const url = `https://restapi.amap.com/v3/geocode/regeo?key=${encodeURIComponent(
        amapApiKey
      )}&location=${lng.toFixed(6)},${lat.toFixed(6)}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
      if (res.ok) {
        const d = (await res.json()) as {
          status?: string;
          regeocode?: {
            addressComponent?: {
              city?: string | string[];
              province?: string;
              district?: string | string[];
              streetNumber?: { street?: string };
            };
          };
        };
        const ac = d.regeocode?.addressComponent;
        if (d.status === "1" && ac) {
          const city = typeof ac.city === "string" && ac.city ? ac.city : ac.province || "";
          const dist = typeof ac.district === "string" ? ac.district : "";
          const street = ac.streetNumber?.street || "";
          const label = [city, dist, street].filter(Boolean).join("·");
          if (label) return label;
        }
      }
    } catch {
      // fallback below
    }
  }

  try {
    const res = await fetch(`https://photon.komoot.io/reverse?lat=${lat}&lon=${lng}`, {
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "application/json",
        "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
      },
      signal: AbortSignal.timeout(6000),
    });
    if (res.ok) {
      const d = (await res.json()) as {
        features?: Array<{
          properties?: { city?: string; district?: string; street?: string; name?: string };
        }>;
      };
      const p = d.features?.[0]?.properties;
      if (p) {
        const label = [p.city, p.district, p.street || p.name].filter(Boolean).slice(0, 3).join("·");
        if (label) return label;
      }
    }
  } catch {
    // ignore
  }

  return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
}
