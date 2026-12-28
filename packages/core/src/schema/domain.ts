export type RegionTag = "CN" | "GLOBAL" | "JP" | "US" | "EU";

export type DomainPrimitive = "place" | "offer" | "route" | "state" | "gap";

export type PluginRuntime = "server" | "client";

export type CapabilityRole =
  | "discovery"
  | "hydration"
  | "commerce"
  | "spatial"
  | "context"
  | "reality";

export type CapabilitySlot =
  | "geo"
  | "routing"
  | "reviews"
  | "commerce.hotel"
  | "context"
  | "reality";

export type PluginTier = "fallback" | "enhanced" | "personal_auth";

export type AuthMode =
  | "zero_key"
  | "api_key"
  | "llm_derived"
  | "browser_session"
  | "local_import"
  | "device_permission"
  | "oauth";

export type AuthState =
  | "zero_key"
  | "api_authenticated"
  | "guest_public"
  | "logged_in_session"
  | "local_imported"
  | "device_granted"
  | "unconfigured";

export type EvidenceLevel =
  | "live_api"
  | "verified_scrape"
  | "community_signal"
  | "deep_link_unverified"
  | "user_profile";

export type IdealPillarId =
  | "pillar_1_truth"
  | "pillar_2_decision"
  | "pillar_3_action"
  | "pillar_4_multiturn";

export type LocationAnchorPrecision =
  | "exact_gps"
  | "district_manual"
  | "city_ip"
  | "future_calendar";

export type LocationAnchorFreshness = "live_moving" | "static_planned";

export interface LocationAnchor {
  lat: number;
  lng: number;
  label: string;
  source: "gps" | "manual";
  precision?: LocationAnchorPrecision;
  freshness?: LocationAnchorFreshness;
  providerId?: string;
}

export interface PlaceMediaItem {
  url: string;
  caption?: string;
  kind: "photo" | "video_cover";
}

export type PlaceVerifyStatus = "open_verified" | "check_before_go" | "closed_warning";

export type PlaceDisplayMode = "explore" | "narrow" | "action";

export interface CanonicalPlace {
  id: string;
  index: number;
  name: string;
  category: string;
  cuisine?: string;
  address?: string;
  neighborhood?: string;
  lat: number;
  lng: number;
  distanceMeters?: number;
  rating?: number;
  reviewCount?: number;
  priceLevel?: string;
  openingHours?: string;
  phone?: string;
  website?: string;
  editorialSummary?: string;
  caveat?: string;
  trustBadges?: string[];
  verifyStatus?: PlaceVerifyStatus;
  askScript?: string;
  media?: PlaceMediaItem[];
  communitySnippet?: string;
  communitySourceUrl?: string;
  tags: string[];
  appleMapsUrl: string;
  googleMapsUrl: string;
}

export interface POIDeckCard {
  cardType: "poi_deck";
  id: string;
  title: string;
  subtitle?: string;
  displayMode: PlaceDisplayMode;
  anchor: {
    lat: number;
    lng: number;
    label: string;
  };
  items: CanonicalPlace[];
  providerId: string;
  providerLabel: string;
  reviewProviderLabel?: string;
}

export interface ItineraryStop {
  id: string;
  index: number;
  name: string;
  lat: number;
  lng: number;
  address?: string;
  timeSlot?: string;
  durationMins?: number;
  category?: string;
  tip: string;
  backupOption?: string;
  appleMapsUrl: string;
  googleMapsUrl: string;
  legToNext?: {
    distanceKm: number;
    durationMins: number;
    mode: "foot" | "driving";
  };
}

export interface ItineraryDay {
  dayNumber: number;
  theme: string;
  date?: string;
  weather?: {
    condition: string;
    tempMinC: number;
    tempMaxC: number;
    rainProbPct: number;
    icon: "sun" | "cloud" | "rain" | "snow" | "storm";
  };
  stops: ItineraryStop[];
  totalDistanceKm: number;
  totalMoveMins: number;
  reorderedForFlow: boolean;
  savedKm?: number;
  routeGeoJson?: {
    type: "LineString";
    coordinates: [number, number][];
  };
  googleMapsRouteUrl: string;
  appleMapsFirstStopUrl: string;
}

export interface SpatialItineraryCard {
  cardType: "spatial_itinerary";
  id: string;
  city: string;
  title: string;
  travelMode: "foot" | "driving";
  days: ItineraryDay[];
  totalKm: number;
  providerId: string;
  providerLabel: string;
}

export interface HotelChannelQuote {
  channel: string;
  channelType: "official" | "aggregator" | "ota";
  roomName?: string;
  cancellationPolicy: "refundable" | "non_refundable" | "verify_live";
  breakfastIncluded?: boolean;
  totalPrice?: number;
  perNightPrice?: number;
  currency?: string;
  priceLabel: string;
  perkNote: string;
  deepLink: string;
  isLowest?: boolean;
  isLowestRefundable?: boolean;
  authState?: AuthState;
}

export interface HotelRateGroup {
  policyType: "refundable" | "non_refundable";
  title: string;
  subtitle: string;
  quotes: HotelChannelQuote[];
}

export interface HotelAccCard {
  cardType: "hotel_acc";
  id: string;
  hotel: {
    name: string;
    city: string;
    address?: string;
    neighborhood?: string;
    lat?: number;
    lng?: number;
    rating?: number;
    reviewCount?: number;
    website?: string;
    appleMapsUrl?: string;
    googleMapsUrl?: string;
  };
  checkIn: string;
  checkOut: string;
  nights: number;
  adults: number;
  roomPreference: string;
  providerId: string;
  priceMode: "live_api" | "local_browser_live" | "deep_link_verify";
  priceModeLabel: string;
  authState: AuthState;
  authStateLabel: string;
  priceInsight?: string;
  publicSnippets?: Array<{
    title: string;
    snippet: string;
    url: string;
  }>;
  rateGroups: HotelRateGroup[];
  loyaltyNote: string;
  replacePrevious?: boolean;
}

export interface MemoryUpdatedCard {
  cardType: "memory_updated";
  id: string;
  section: string;
  summary: string;
}

export interface CapabilityUpgradeSuggestion {
  gapId: string;
  slot: CapabilitySlot;
  pillarId: IdealPillarId;
  pillarLabel: string;
  gapSummary: string;
  upgradeBenefit: string;
  targetPluginId: string;
  targetPluginName: string;
  installKind: "builtin_configure" | "community_roadmap";
  canRerunInPlace: boolean;
  wishlistTitle?: string;
}

export interface CapabilityUpgradeCard {
  cardType: "capability_upgrade";
  id: string;
  region: RegionTag;
  mode: "hybrid_semantic" | "deterministic_rule";
  turnReflection?: string;
  suggestions: CapabilityUpgradeSuggestion[];
}

export interface CapabilityWishlistEntry {
  gapId: string;
  title: string;
  slot: CapabilitySlot;
  pillarId: IdealPillarId;
  pillarLabel: string;
  lastGapSummary: string;
  upgradeBenefit: string;
  hitCount: number;
  lastSeenAt: string;
  sampleQueries: string[];
}

export type OfferKind =
  | "flight"
  | "hotel"
  | "train"
  | "car_rental"
  | "dining_deal"
  | "general";

export type OfferPriceScope =
  | "live_verified"
  | "guest_public"
  | "member_logged_in"
  | "cached_reference";

export interface CanonicalOffer {
  id: string;
  index: number;
  kind: OfferKind;
  provider: string;
  title: string;
  subtitle?: string;
  priceAmount?: number;
  currency?: string;
  priceFormatted: string;
  priceScope: OfferPriceScope;
  isDirect?: boolean;
  recommended?: boolean;
  fulfillmentBadges: string[];
  verdict?: string;
  caveat?: string;
  bookingUrl?: string;
}

export interface OfferDeckCard {
  cardType: "offer_deck";
  id: string;
  kind: OfferKind;
  title: string;
  subtitle?: string;
  priceDisclaimer?: string;
  sourceLabel: string;
  items: CanonicalOffer[];
}

export type OlsaCard =
  | POIDeckCard
  | OfferDeckCard
  | SpatialItineraryCard
  | HotelAccCard
  | MemoryUpdatedCard
  | CapabilityUpgradeCard;

export interface ToolActivity {
  id: string;
  name: string;
  label: string;
  pluginId?: string;
  status: "running" | "done" | "error";
  detail?: string;
}

export interface SessionCandidate {
  name: string;
  city?: string;
  category?: string;
  note?: string;
  status: "active" | "eliminated";
  reason?: string;
}

export interface VerifiedFactEntry {
  entity: string;
  fact: string;
  source: string;
}

export interface SessionState {
  turnCount: number;
  targetCity?: string;
  targetRegion?: RegionTag;
  activeConstraints: string[];
  candidatePool: SessionCandidate[];
  verifiedFacts: VerifiedFactEntry[];
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  thinkingNotes?: string[];
  tools?: ToolActivity[];
  cards?: OlsaCard[];
  createdAt: number;
}
