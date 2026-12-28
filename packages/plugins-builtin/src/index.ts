import type { OlsaPlugin } from "@olsa/core";
import {
  contextLocationGpsPlugin,
  contextLocationManualPlugin,
} from "./context-location";
import { contextTasteProfilePlugin } from "./context-profile";
import { contextSocialImportPlugin } from "./context-social-import";
import { geoAmapPlugin } from "./geo-amap";
import { geoGooglePlugin } from "./geo-google";
import { geoOsmPlugin } from "./geo-osm";
import { hotelDeepLinksPlugin } from "./hotel-deeplinks";
import { hotelGoogleLocalPlugin } from "./hotel-google-local";
import { hotelSerpApiPlugin } from "./hotel-serpapi";
import { realityLivePlugin } from "./reality-live";
import { reviewsOpenRouterPlugin } from "./reviews-openrouter";
import { reviewsTavilyPlugin } from "./reviews-tavily";
import { reviewsWebOpenPlugin } from "./reviews-web-open";
import { routingOsrmMeteoPlugin } from "./routing-osrm-meteo";

export {
  geoOsmPlugin,
  geoAmapPlugin,
  geoGooglePlugin,
  routingOsrmMeteoPlugin,
  reviewsWebOpenPlugin,
  reviewsOpenRouterPlugin,
  reviewsTavilyPlugin,
  hotelSerpApiPlugin,
  hotelGoogleLocalPlugin,
  hotelDeepLinksPlugin,
  realityLivePlugin,
  contextLocationGpsPlugin,
  contextLocationManualPlugin,
  contextTasteProfilePlugin,
  contextSocialImportPlugin,
};

export * from "./shared/geo-utils";
export * from "./shared/hotel-utils";

/**
 * Complete built-in reference plugin pack for OLSA (Server + Client runtimes).
 * Every plugin implements the exact public OlsaPlugin spec with zero privileged kernel hooks.
 */
export const BUILTIN_PLUGINS: OlsaPlugin[] = [
  geoOsmPlugin,
  geoAmapPlugin,
  geoGooglePlugin,
  routingOsrmMeteoPlugin,
  reviewsWebOpenPlugin,
  reviewsOpenRouterPlugin,
  reviewsTavilyPlugin,
  hotelSerpApiPlugin,
  hotelGoogleLocalPlugin,
  hotelDeepLinksPlugin,
  realityLivePlugin,
  contextLocationGpsPlugin,
  contextLocationManualPlugin,
  contextTasteProfilePlugin,
  contextSocialImportPlugin,
];
