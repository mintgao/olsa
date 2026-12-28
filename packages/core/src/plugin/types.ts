import type { LLMConfig } from "../schema/config";
import type {
  AuthMode,
  AuthState,
  CanonicalPlace,
  CapabilityRole,
  CapabilitySlot,
  DomainPrimitive,
  EvidenceLevel,
  HotelAccCard,
  LocationAnchor,
  PluginRuntime,
  PluginTier,
  RegionTag,
  SpatialItineraryCard,
} from "../schema/domain";

export interface PluginConfigField {
  key: string;
  label: string;
  type: "secret" | "text" | "textarea" | "select" | "toggle";
  required?: boolean;
  placeholder?: string;
  helpText?: string;
  options?: Array<{ value: string; label: string }>;
}

export interface OlsaPluginManifest {
  id: string;
  name: string;
  shortName: string;
  version: string;
  slot: CapabilitySlot;
  /** Execution host: server (Node/Bun harness) or client (browser/device sensor) */
  runtime?: PluginRuntime;
  /** Functional role in the OLSA Domain IR pipeline */
  capabilityRole?: CapabilityRole;
  /** Which of the 5 Canonical Primitives this plugin hydrates or serves */
  targetPrimitives?: DomainPrimitive[];
  tier: PluginTier;
  regions: RegionTag[];
  authMode: AuthMode;
  priority?: number;
  providesSignals: string[];
  description: string;
  upgradePitch: string;
  setupGuideUrl?: string;
  configFields?: PluginConfigField[];
  defaultEnabled?: boolean;
}

export interface PluginRuntimeContext {
  settings: Record<string, string>;
  llm: LLMConfig;
  anchor?: LocationAnchor | null;
  authStateOverride?: AuthState;
  readTextStore?: (key: string) => string;
  writeTextStore?: (key: string, value: string) => void;
  appendTasteProfile?: (section: string, note: string) => string;
  readTasteProfile?: () => string;
}

export interface BaseOlsaPlugin {
  manifest: OlsaPluginManifest;
  isReady(ctx: PluginRuntimeContext): boolean;
  getAuthState(ctx: PluginRuntimeContext): AuthState;
}

/* ---------------- Slot 1: Geo & POI ---------------- */

export interface GeoSearchInput {
  query: string;
  locationName?: string;
  lat?: number;
  lng?: number;
  category?: "food" | "cafe" | "bar" | "hotel" | "sight" | "any";
  radiusMeters?: number;
  limit?: number;
}

export interface GeoGeocodeResult {
  lat: number;
  lng: number;
  label: string;
  city?: string;
}

export interface GeoSearchOutput {
  places: CanonicalPlace[];
  anchor?: { lat: number; lng: number; label: string };
  summaryText: string;
  signals: string[];
  evidenceLevel: EvidenceLevel;
  degradedReason?: string;
}

export interface GeoPlugin extends BaseOlsaPlugin {
  manifest: OlsaPluginManifest & { slot: "geo" };
  searchPlaces(input: GeoSearchInput, ctx: PluginRuntimeContext): Promise<GeoSearchOutput>;
  lookupPlace?(
    name: string,
    city: string,
    ctx: PluginRuntimeContext
  ): Promise<CanonicalPlace | null>;
  geocode?(
    query: string,
    ctx: PluginRuntimeContext,
    bias?: { lat: number; lng: number }
  ): Promise<GeoGeocodeResult | null>;
}

/* ---------------- Slot 2: Spatial Routing ---------------- */

export interface RoutingStopInput {
  name: string;
  lat?: number;
  lng?: number;
  address?: string;
  timeSlot?: string;
  durationMins?: number;
  category?: string;
  tip: string;
  backupOption?: string;
}

export interface RoutingDayInput {
  dayNumber: number;
  theme: string;
  date?: string;
  stops: RoutingStopInput[];
}

export interface PlanItineraryInput {
  city: string;
  title: string;
  travelMode?: "foot" | "driving";
  days: RoutingDayInput[];
}

export interface PlanItineraryOutput {
  card: SpatialItineraryCard;
  summaryText: string;
  signals: string[];
  evidenceLevel: EvidenceLevel;
}

export interface RoutingPlugin extends BaseOlsaPlugin {
  manifest: OlsaPluginManifest & { slot: "routing" };
  planItinerary(
    input: PlanItineraryInput,
    ctx: PluginRuntimeContext,
    geocodeFn: (query: string, bias?: { lat: number; lng: number }) => Promise<GeoGeocodeResult | null>
  ): Promise<PlanItineraryOutput>;
}

/* ---------------- Slot 3: Reviews & Local Vibe ---------------- */

export interface MineReviewsInput {
  placeOrTopic: string;
  city: string;
  focus?: string;
}

export interface ReviewSnippet {
  source: string;
  title: string;
  snippet: string;
  url: string;
}

export interface MineReviewsOutput {
  snippets: ReviewSnippet[];
  summaryText: string;
  signals: string[];
  evidenceLevel: EvidenceLevel;
  degradedReason?: string;
}

export interface ReviewsPlugin extends BaseOlsaPlugin {
  manifest: OlsaPluginManifest & { slot: "reviews" };
  mineReviews(input: MineReviewsInput, ctx: PluginRuntimeContext): Promise<MineReviewsOutput>;
}

/* ---------------- Slot 4: Hotel Commerce ---------------- */

export interface CompareHotelInput {
  hotelName: string;
  city: string;
  checkIn?: string;
  checkOut?: string;
  adults?: number;
  roomPreference?: string;
  replacePrevious?: boolean;
}

export interface CompareHotelOutput {
  card?: HotelAccCard;
  summaryText: string;
  signals: string[];
  evidenceLevel: EvidenceLevel;
  authState: AuthState;
  degradedReason?: string;
}

export interface HotelCommercePlugin extends BaseOlsaPlugin {
  manifest: OlsaPluginManifest & { slot: "commerce.hotel" };
  compareHotel(
    input: CompareHotelInput,
    ctx: PluginRuntimeContext,
    geocodeFn: (query: string) => Promise<GeoGeocodeResult | null>
  ): Promise<CompareHotelOutput>;
}

/* ---------------- Slot 5: Personal Context & Taste ---------------- */

export interface ContextBlock {
  pluginId: string;
  title: string;
  content: string;
  signals: string[];
}

export interface ContextPlugin extends BaseOlsaPlugin {
  manifest: OlsaPluginManifest & { slot: "context" };
  getContextBlock(ctx: PluginRuntimeContext): ContextBlock | null;
  appendMemory?(section: string, note: string, ctx: PluginRuntimeContext): string;
}

/* ---------------- Slot 6: Live Reality Verification ---------------- */

export interface CheckRealityInput {
  city: string;
  url?: string;
}

export interface CheckRealityOutput {
  summaryText: string;
  signals: string[];
  evidenceLevel: EvidenceLevel;
}

export interface RealityPlugin extends BaseOlsaPlugin {
  manifest: OlsaPluginManifest & { slot: "reality" };
  checkReality(
    input: CheckRealityInput,
    ctx: PluginRuntimeContext,
    geocodeFn: (query: string) => Promise<GeoGeocodeResult | null>
  ): Promise<CheckRealityOutput>;
}

export type OlsaPlugin =
  | GeoPlugin
  | RoutingPlugin
  | ReviewsPlugin
  | HotelCommercePlugin
  | ContextPlugin
  | RealityPlugin;

/* ---------------- UI Status View (Dynamic Capabilities Hub) ---------------- */

export interface MaskedPluginFieldValue {
  key: string;
  hasValue: boolean;
  preview: string;
  plainValue?: string;
}

export interface PluginStatusView {
  manifest: OlsaPluginManifest;
  enabled: boolean;
  ready: boolean;
  authState: AuthState;
  authStateLabel: string;
  fieldValues: Record<string, MaskedPluginFieldValue>;
}
