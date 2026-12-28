import type {
  DomainPrimitive,
  HostShellManifest,
  SurfaceSlotPreference,
} from "@olsa/core";
import { getEffectiveSurfacePrefs } from "@/plugins/registry";

export const WEB_SHELL_ID = "shell.web.surface";
export const WEB_SHELL_VERSION = "0.3.0";

/**
 * Dynamically constructs this Web Host Shell's live registration manifest.
 * If the user disables a Surface UI primitive (e.g. turns off Place or Offer cards),
 * supportedPrimitives updates automatically so the Gateway Brain adapts its output!
 */
export function buildWebHostShellManifest(
  surfacePrefs?: Record<string, SurfaceSlotPreference>
): HostShellManifest {
  const eff = getEffectiveSurfacePrefs(surfacePrefs);
  const primitives = new Set<DomainPrimitive>();

  if (eff["ui.card.place"]?.enabled) primitives.add("place");
  if (eff["ui.card.offer"]?.enabled || eff["ui.card.hotel"]?.enabled) {
    primitives.add("offer");
  }
  if (eff["ui.card.itinerary"]?.enabled) primitives.add("route");
  if (eff["ui.chrome.location"]?.enabled || eff["ui.chrome.session_ledger"]?.enabled) {
    primitives.add("state");
  }
  if (eff["ui.chrome.capability_radar"]?.enabled) primitives.add("gap");

  const activeSurfaceSlots = Object.entries(eff)
    .filter(([, pref]) => pref.enabled)
    .map(([slot]) => slot);

  return {
    id: WEB_SHELL_ID,
    name: "OLSA Web Surface",
    version: WEB_SHELL_VERSION,
    platform: "web",
    protocolVersion: "0.3",
    supportedPrimitives: [...primitives],
    activeSurfaceSlots,
    clientCapabilities: [
      "olsa.context.location.gps",
      "olsa.context.location.manual",
    ],
    renderHints: {
      compactText: false,
      supportsInteractiveCards:
        eff["ui.card.place"]?.enabled ||
        eff["ui.card.offer"]?.enabled ||
        eff["ui.card.hotel"]?.enabled ||
        eff["ui.card.itinerary"]?.enabled,
      supportsMap:
        eff["ui.card.place"]?.enabled || eff["ui.card.itinerary"]?.enabled,
    },
  };
}
