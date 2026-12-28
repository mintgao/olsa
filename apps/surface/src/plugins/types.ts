import type { ReactNode } from "react";

export type SurfaceSlotId =
  | "ui.tool_trace"
  | "ui.card.place"
  | "ui.card.offer"
  | "ui.card.hotel"
  | "ui.card.itinerary"
  | "ui.chrome.location"
  | "ui.chrome.session_ledger"
  | "ui.chrome.capability_radar";

export interface SurfaceSlotDefinition {
  slot: SurfaceSlotId;
  primitive: "Place" | "Offer" | "Route" | "State" | "Gap" | "Meta";
  title: string;
  description: string;
  defaultEnabled: boolean;
  defaultPluginId: string;
}

export interface SurfacePluginManifest {
  id: string;
  slot: SurfaceSlotId;
  name: string;
  shortName: string;
  version: string;
  badge?: string;
  description: string;
}

export interface SurfacePlugin<TProps = Record<string, unknown>> {
  manifest: SurfacePluginManifest;
  render: (props: TProps) => ReactNode;
}
