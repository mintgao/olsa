import type { ItineraryDay, ItineraryStop, RoutingPlugin, SpatialItineraryCard } from "@olsa/core";
import {
  USER_AGENT,
  buildAppleMapsUrl,
  buildGoogleMapsUrl,
  haversineMeters,
  makeId,
  mapWeatherCode,
} from "./shared/geo-utils";

function pathMeters(stops: Array<{ lat: number; lng: number }>): number {
  let sum = 0;
  for (let i = 0; i < stops.length - 1; i++) {
    sum += haversineMeters(stops[i].lat, stops[i].lng, stops[i + 1].lat, stops[i + 1].lng);
  }
  return sum;
}

function optimizeStopOrder<T extends { lat: number; lng: number }>(
  stops: T[]
): { ordered: T[]; reordered: boolean; savedMeters: number } {
  if (stops.length < 3) return { ordered: stops, reordered: false, savedMeters: 0 };
  const orig = pathMeters(stops);
  const visited = new Set<number>([0]);
  const nn: T[] = [stops[0]];
  let current = stops[0];

  while (nn.length < stops.length) {
    let bestIdx = -1;
    let bestDist = Infinity;
    for (let i = 0; i < stops.length; i++) {
      if (visited.has(i)) continue;
      const d = haversineMeters(current.lat, current.lng, stops[i].lat, stops[i].lng);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    if (bestIdx === -1) break;
    visited.add(bestIdx);
    nn.push(stops[bestIdx]);
    current = stops[bestIdx];
  }

  const opt = pathMeters(nn);
  if (orig - opt > 350 && opt < orig * 0.88) {
    return { ordered: nn, reordered: true, savedMeters: orig - opt };
  }
  return { ordered: stops, reordered: false, savedMeters: 0 };
}

async function fetchOsrmRoute(
  stops: Array<{ lat: number; lng: number }>,
  mode: "foot" | "driving"
): Promise<{
  geometry?: { type: "LineString"; coordinates: [number, number][] };
  legs: Array<{ distanceKm: number; durationMins: number }>;
  totalKm: number;
  totalMins: number;
} | null> {
  if (stops.length < 2) return null;
  const coords = stops.map((s) => `${s.lng.toFixed(6)},${s.lat.toFixed(6)}`).join(";");
  try {
    const res = await fetch(
      `https://router.project-osrm.org/route/v1/${mode}/${coords}?overview=full&geometries=geojson`,
      {
        headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
        signal: AbortSignal.timeout(8000),
      }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      routes?: Array<{
        distance: number;
        duration: number;
        geometry?: { type: "LineString"; coordinates: [number, number][] };
        legs?: Array<{ distance: number; duration: number }>;
      }>;
    };
    const route = data.routes?.[0];
    if (!route) return null;
    return {
      geometry: route.geometry,
      legs: (route.legs || []).map((l) => ({
        distanceKm: Math.round((l.distance / 1000) * 10) / 10,
        durationMins: Math.max(1, Math.round(l.duration / 60)),
      })),
      totalKm: Math.round((route.distance / 1000) * 10) / 10,
      totalMins: Math.max(1, Math.round(route.duration / 60)),
    };
  } catch {
    return null;
  }
}

async function fetchDailyWeather(lat: number, lng: number) {
  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(
      4
    )}&longitude=${lng.toFixed(
      4
    )}&daily=weathercode,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=7`;
    const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      daily?: {
        time: string[];
        weathercode: number[];
        temperature_2m_max: number[];
        temperature_2m_min: number[];
        precipitation_probability_max?: number[];
      };
    };
    const d = data.daily;
    if (!d?.time) return [];
    return d.time.map((date, i) => {
      const mapped = mapWeatherCode(d.weathercode[i] ?? 0);
      return {
        date,
        condition: mapped.condition,
        icon: mapped.icon,
        tempMinC: Math.round(d.temperature_2m_min[i] ?? 0),
        tempMaxC: Math.round(d.temperature_2m_max[i] ?? 0),
        rainProbPct: Math.round(d.precipitation_probability_max?.[i] ?? 0),
      };
    });
  } catch {
    return [];
  }
}

function buildGoogleMapsRouteUrl(
  stops: Array<{ lat: number; lng: number }>,
  mode: "foot" | "driving"
): string {
  if (stops.length === 0) return "https://www.google.com/maps";
  if (stops.length === 1) {
    return `https://www.google.com/maps/search/?api=1&query=${stops[0].lat},${stops[0].lng}`;
  }
  const origin = `${stops[0].lat.toFixed(6)},${stops[0].lng.toFixed(6)}`;
  const dest = `${stops[stops.length - 1].lat.toFixed(6)},${stops[stops.length - 1].lng.toFixed(6)}`;
  const waypoints = stops
    .slice(1, -1)
    .map((s) => `${s.lat.toFixed(6)},${s.lng.toFixed(6)}`)
    .join("|");
  const params = new URLSearchParams({
    api: "1",
    origin,
    destination: dest,
    travelmode: mode === "foot" ? "walking" : "driving",
  });
  if (waypoints) params.set("waypoints", waypoints);
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

export const routingOsrmMeteoPlugin: RoutingPlugin = {
  manifest: {
    id: "olsa.routing.osrm-meteo",
    name: "OSRM 防折返路线 + 天气",
    shortName: "OSRM + Open-Meteo",
    version: "0.1.0",
    slot: "routing",
    tier: "fallback",
    regions: ["GLOBAL", "CN", "JP", "US", "EU"],
    authMode: "zero_key",
    priority: 20,
    providesSignals: ["anti_backtrack_route", "real_travel_times", "daily_weather"],
    description: "开源实时步行/驾车路径几何计算、自动防折返重排与 7 天天气预报，免 Key 开箱即用。",
    upgradePitch: "默认免 Key 已启用，支持真实路径绘制与一键导出导航。",
    defaultEnabled: true,
  },

  isReady() {
    return true;
  },

  getAuthState() {
    return "zero_key";
  },

  async planItinerary(input, _ctx, geocodeFn) {
    const mode = input.travelMode || "foot";
    const cityGeo = await geocodeFn(input.city);
    const weatherDays = cityGeo ? await fetchDailyWeather(cityGeo.lat, cityGeo.lng) : [];

    const resultDays: ItineraryDay[] = [];
    let grandTotalKm = 0;

    for (let dIdx = 0; dIdx < input.days.length; dIdx++) {
      const day = input.days[dIdx];
      const resolvedStops = await Promise.all(
        day.stops.map(async (stop) => {
          if (stop.lat !== undefined && stop.lng !== undefined) {
            return { ...stop, lat: stop.lat, lng: stop.lng };
          }
          const geo = await geocodeFn(
            `${stop.name} ${input.city}`,
            cityGeo ? { lat: cityGeo.lat, lng: cityGeo.lng } : undefined
          );
          if (geo) {
            return {
              ...stop,
              lat: geo.lat,
              lng: geo.lng,
              address: stop.address || geo.label,
            };
          }
          return null;
        })
      );

      const validStops = resolvedStops.filter(
        (s): s is NonNullable<typeof s> => s !== null
      );

      const { ordered, reordered, savedMeters } = optimizeStopOrder(validStops);
      const osrm = await fetchOsrmRoute(ordered, mode);

      const formattedStops: ItineraryStop[] = ordered.map((s, idx) => {
        const leg = osrm?.legs[idx];
        const fallbackLeg =
          !leg && idx < ordered.length - 1
            ? (() => {
                const distM =
                  haversineMeters(
                    s.lat,
                    s.lng,
                    ordered[idx + 1].lat,
                    ordered[idx + 1].lng
                  ) * 1.25;
                const speedMPerMin = mode === "foot" ? 75 : 500;
                return {
                  distanceKm: Math.round((distM / 1000) * 10) / 10,
                  durationMins: Math.max(1, Math.round(distM / speedMPerMin)),
                  mode,
                };
              })()
            : undefined;

        return {
          id: makeId("stop"),
          index: idx + 1,
          name: s.name,
          lat: s.lat,
          lng: s.lng,
          address: s.address,
          timeSlot: s.timeSlot,
          durationMins: s.durationMins,
          category: s.category,
          tip: s.tip,
          backupOption: s.backupOption,
          appleMapsUrl: buildAppleMapsUrl(s.name, s.lat, s.lng),
          googleMapsUrl: buildGoogleMapsUrl(s.name, s.lat, s.lng),
          legToNext: leg ? { ...leg, mode } : fallbackLeg,
        };
      });

      const totalDistanceKm =
        osrm?.totalKm ??
        Math.round(
          formattedStops.reduce((acc, s) => acc + (s.legToNext?.distanceKm ?? 0), 0) * 10
        ) / 10;
      const totalMoveMins =
        osrm?.totalMins ??
        formattedStops.reduce((acc, s) => acc + (s.legToNext?.durationMins ?? 0), 0);

      grandTotalKm += totalDistanceKm;
      const w = weatherDays[dIdx];

      resultDays.push({
        dayNumber: day.dayNumber,
        theme: day.theme,
        date: day.date || w?.date,
        weather: w
          ? {
              condition: w.condition,
              tempMinC: w.tempMinC,
              tempMaxC: w.tempMaxC,
              rainProbPct: w.rainProbPct,
              icon: w.icon,
            }
          : undefined,
        stops: formattedStops,
        totalDistanceKm,
        totalMoveMins,
        reorderedForFlow: reordered,
        savedKm: savedMeters > 0 ? Math.round((savedMeters / 1000) * 10) / 10 : undefined,
        routeGeoJson: osrm?.geometry,
        googleMapsRouteUrl: buildGoogleMapsRouteUrl(ordered, mode),
        appleMapsFirstStopUrl: formattedStops[0]?.appleMapsUrl || "https://maps.apple.com",
      });
    }

    const card: SpatialItineraryCard = {
      cardType: "spatial_itinerary",
      id: makeId("itin"),
      city: input.city,
      title: input.title,
      travelMode: mode,
      days: resultDays,
      totalKm: Math.round(grandTotalKm * 10) / 10,
      providerId: "olsa.routing.osrm-meteo",
      providerLabel: "OSRM + Open-Meteo",
    };

    const summaryText = resultDays
      .map(
        (d) =>
          `Day ${d.dayNumber} (${d.theme}): ${d.stops.map((s) => s.name).join(" → ")} | 总${
            mode === "foot" ? "步行" : "驾车"
          } ${d.totalDistanceKm}km (~${d.totalMoveMins}min)${
            d.reorderedForFlow ? ` [已自动防折返重排，省 ${d.savedKm}km]` : ""
          }${
            d.weather
              ? ` | 天气 ${d.weather.condition} ${d.weather.tempMinC}-${d.weather.tempMaxC}°C 降雨${d.weather.rainProbPct}%`
              : ""
          }`
      )
      .join("\n");

    return {
      card,
      summaryText,
      signals: ["anti_backtrack_route", "real_travel_times", "daily_weather"],
      evidenceLevel: "live_api",
    };
  },
};
