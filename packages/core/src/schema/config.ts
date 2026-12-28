import type { AuthState } from "./domain";
import type { ExternalExtensionConfig } from "./external";

export type LLMProvider = "openai-compatible" | "anthropic" | "gemini";

export interface LLMConfig {
  provider: LLMProvider;
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface MaskedLLMConfig {
  provider: LLMProvider;
  baseUrl: string;
  model: string;
  hasApiKey: boolean;
  apiKeyPreview: string;
}

export interface PluginUserConfig {
  enabled: boolean;
  settings: Record<string, string>;
  authStateOverride?: AuthState;
}

export interface SurfaceSlotPreference {
  enabled: boolean;
  activePluginId: string;
}

export interface OlsaWorkspaceConfig {
  llm: LLMConfig;
  plugins: Record<string, PluginUserConfig>;
  surface: Record<string, SurfaceSlotPreference>;
  externalExtensions: ExternalExtensionConfig[];
  dismissedGapIds: string[];
}
