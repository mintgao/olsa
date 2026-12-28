import type {
  AuthState,
  CapabilitySlot,
  CapabilityUpgradeCard,
  OlsaCard,
  PluginTier,
  RegionTag,
  SessionState,
} from "./domain";

export type TaskArchetype =
  | "discover_poi"
  | "plan_itinerary"
  | "compare_hotel"
  | "verify_reality"
  | "general_local";

export interface PluginInvocationRecord {
  slot: CapabilitySlot;
  pluginId: string;
  pluginName: string;
  tier: PluginTier;
  authState: AuthState;
  signals: string[];
  ok: boolean;
  degradedReason?: string;
}

export interface ToolTraceEntry {
  toolName: string;
  pluginId?: string;
  argsSummary: string;
  resultExcerpt: string;
  ok: boolean;
}

export interface TurnTelemetry {
  userQuery: string;
  targetCity?: string;
  targetRegion: RegionTag;
  archetypes: TaskArchetype[];
  invocations: PluginInvocationRecord[];
  toolTraces: ToolTraceEntry[];
  assistantAnswer?: string;
  activeContextSignals: string[];
  yieldedSignals: Set<string>;
}

export type StreamEvent =
  | { type: "tool_start"; id: string; name: string; label: string; pluginId?: string }
  | { type: "tool_end"; id: string; name: string; status: "done" | "error"; detail?: string }
  | { type: "reset_prose"; note?: string }
  | { type: "card"; card: OlsaCard }
  | { type: "session_state"; state: SessionState }
  | { type: "reflection_start" }
  | { type: "capability_upgrade"; card: CapabilityUpgradeCard }
  | { type: "text_delta"; text: string }
  | { type: "error"; message: string }
  | { type: "done" };
