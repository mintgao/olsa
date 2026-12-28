"use client";

import { useEffect, useRef } from "react";
import * as maplibregl from "maplibre-gl";

export interface MapMarker {
  id: string;
  index: number;
  name: string;
  lat: number;
  lng: number;
  rating?: number;
  accent?: "amber" | "sky" | "emerald";
}

interface MapCanvasProps {
  markers: MapMarker[];
  activeId?: string;
  routeGeoJson?: {
    type: "LineString";
    coordinates: [number, number][];
  };
  heightClass?: string;
  onSelectMarker?: (id: string) => void;
}

const STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";

export default function MapCanvas({
  markers,
  activeId,
  routeGeoJson,
  heightClass = "h-56",
  onSelectMarker,
}: MapCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<Map<string, { marker: maplibregl.Marker; el: HTMLButtonElement }>>(
    new Map()
  );
  const lastMarkersKeyRef = useRef<string>("");

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    maplibregl.setWorkerUrl("./maplibre-gl-worker.mjs");
    const first = markers[0] || { lng: -74.0027, lat: 40.7336 };

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: STYLE_URL,
      center: [first.lng, first.lat],
      zoom: 13.5,
      attributionControl: { compact: true },
    });

    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      markersRef.current.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update markers and route line when inputs change
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const markersKey = markers.map((m) => `${m.id}:${m.lat.toFixed(5)},${m.lng.toFixed(5)}`).join("|") +
      "#" +
      (routeGeoJson?.coordinates.length ?? 0);
    const shouldFitBounds = markersKey !== lastMarkersKeyRef.current;
    lastMarkersKeyRef.current = markersKey;

    // Clear old markers
    for (const entry of markersRef.current.values()) {
      entry.marker.remove();
    }
    markersRef.current.clear();

    const bounds = new maplibregl.LngLatBounds();
    for (const m of markers) {
      if (!Number.isFinite(m.lat) || !Number.isFinite(m.lng)) continue;
      const el = document.createElement("button");
      el.type = "button";
      el.title = m.rating ? `${m.name} (★${m.rating.toFixed(1)})` : m.name;
      const hasRating = typeof m.rating === "number" && Number.isFinite(m.rating) && m.rating > 0;
      el.className = hasRating
        ? "marker-pop flex h-6 items-center justify-center rounded-full border-2 px-2 text-[11px] font-bold whitespace-nowrap shadow-lg transition-transform duration-150 cursor-pointer"
        : "marker-pop flex h-7 w-7 items-center justify-center rounded-full border-2 text-xs font-bold shadow-lg transition-transform duration-150 cursor-pointer";
      const isSelected = m.id === activeId;
      el.style.backgroundColor = isSelected
        ? "#ff4d2a"
        : m.accent === "emerald"
        ? "#10b981"
        : "#09090b";
      el.style.borderColor = isSelected ? "#fafafa" : "#52525b";
      el.style.color = "#fafafa";
      el.style.transform = isSelected ? "scale(1.12)" : "scale(1)";
      el.style.zIndex = isSelected ? "20" : "10";
      el.textContent = hasRating
        ? `${m.index} · ★${m.rating!.toFixed(1)}`
        : String(m.index);
      el.onclick = () => onSelectMarker?.(m.id);

      const marker = new maplibregl.Marker({ element: el })
        .setLngLat([m.lng, m.lat])
        .addTo(map);
      markersRef.current.set(m.id, { marker, el });
      bounds.extend([m.lng, m.lat]);
    }

    const applyRouteAndBounds = () => {
      const sourceId = "olsa-route";
      const layerId = "olsa-route-line";
      const casingId = "olsa-route-casing";

      if (routeGeoJson && routeGeoJson.coordinates.length >= 2) {
        const geoData = {
          type: "Feature" as const,
          properties: {},
          geometry: routeGeoJson,
        };
        if (map.getSource(sourceId)) {
          (map.getSource(sourceId) as maplibregl.GeoJSONSource).setData(geoData);
        } else {
          map.addSource(sourceId, { type: "geojson", data: geoData });
          map.addLayer({
            id: casingId,
            type: "line",
            source: sourceId,
            layout: { "line-join": "round", "line-cap": "round" },
            paint: {
              "line-color": "#09090b",
              "line-width": 7,
              "line-opacity": 0.6,
            },
          });
          map.addLayer({
            id: layerId,
            type: "line",
            source: sourceId,
            layout: { "line-join": "round", "line-cap": "round" },
            paint: {
              "line-color": "#ff4d2a",
              "line-width": 4,
              "line-opacity": 0.95,
            },
          });
        }
        for (const [lng, lat] of routeGeoJson.coordinates) {
          bounds.extend([lng, lat]);
        }
      } else {
        if (map.getLayer(layerId)) map.removeLayer(layerId);
        if (map.getLayer(casingId)) map.removeLayer(casingId);
        if (map.getSource(sourceId)) map.removeSource(sourceId);
      }

      if (shouldFitBounds && !bounds.isEmpty()) {
        if (markers.length === 1 && !routeGeoJson) {
          map.flyTo({ center: [markers[0].lng, markers[0].lat], zoom: 15, duration: 400 });
        } else {
          map.fitBounds(bounds, { padding: 48, maxZoom: 15.5, duration: 400 });
        }
      }
    };

    if (map.isStyleLoaded()) {
      applyRouteAndBounds();
    } else {
      map.once("load", applyRouteAndBounds);
    }
  }, [markers, routeGeoJson, activeId, onSelectMarker]);

  // Smooth pan only when user switches active marker within the same set
  const prevActiveIdRef = useRef<string | undefined>(activeId);
  useEffect(() => {
    const map = mapRef.current;
    const changed = prevActiveIdRef.current !== activeId;
    const belongsToSet = activeId ? markers.some((m) => m.id === activeId) : false;
    const isInitialOrDaySwitch =
      prevActiveIdRef.current !== undefined &&
      !markers.some((m) => m.id === prevActiveIdRef.current);
    prevActiveIdRef.current = activeId;

    if (!map || !changed || !activeId || !belongsToSet || isInitialOrDaySwitch) return;
    const found = markers.find((m) => m.id === activeId);
    if (!found) return;
    map.easeTo({ center: [found.lng, found.lat], duration: 350 });
  }, [activeId, markers]);

  return (
    <div className={`relative w-full overflow-hidden bg-zinc-900 ${heightClass}`}>
      <div ref={containerRef} className="h-full w-full" />
    </div>
  );
}
