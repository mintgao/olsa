import type { DomainPrimitive } from "./domain";

export type HostShellPlatform =
  | "web"
  | "ios"
  | "android"
  | "desktop"
  | "im_bot"
  | "cli"
  | "car";

export interface HostShellRenderHints {
  /** True for voice-only, CLI, or IM chat shells where prose should stay extra compact */
  compactText?: boolean;
  /** False when the shell cannot render interactive cards and wants complete prose fallback */
  supportsInteractiveCards?: boolean;
  /** False when the shell cannot display vector maps */
  supportsMap?: boolean;
}

/**
 * Standardized "Host Shell Registration Manifest".
 * Every client (Web Surface, iOS SwiftUI Shell, CLI Shell, IM Bot, CarPlay)
 * is a pluggable shell that handshakes with OLSA Gateway using this exact contract.
 */
export interface HostShellManifest {
  id: string;
  name: string;
  version: string;
  platform: HostShellPlatform;
  protocolVersion: "0.3";
  /** Which of the 5 Canonical Primitives this shell natively renders */
  supportedPrimitives: DomainPrimitive[];
  /** Currently active Surface UI slots declared by this shell */
  activeSurfaceSlots?: string[];
  /** Client-runtime capability plugin IDs physically supported by this host device */
  clientCapabilities: string[];
  renderHints?: HostShellRenderHints;
}

export interface RegisteredShellRecord {
  manifest: HostShellManifest;
  lastSeenAt: string;
}

export interface GatewayHandshakeResponse {
  ok: boolean;
  gatewayVersion: string;
  protocolVersion: "0.3";
  gatewayUrl?: string;
  shellAccepted: HostShellManifest;
  llmConfigured: boolean;
  llmModel: string;
  primitives: DomainPrimitive[];
  activeServerPluginsCount: number;
  activeClientCapabilities: string[];
  externalExtensionsCount: number;
  connectedShells: RegisteredShellRecord[];
}
