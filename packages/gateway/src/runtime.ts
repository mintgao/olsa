import {
  PluginRegistry,
  type HostShellManifest,
  type LocationAnchor,
} from "@olsa/core";
import { BUILTIN_PLUGINS } from "@olsa/plugins-builtin";
import {
  appendTasteProfile,
  readTasteProfile,
  readWorkspaceConfig,
} from "./storage";

/**
 * Single clean wiring point inside @olsa/gateway between:
 * - @olsa/core (Brain + Registry)
 * - @olsa/plugins-builtin (Server + Client plugins)
 * - Local workspace storage (.data/)
 * - Optional HostShellManifest (scopes client-runtime capabilities to what the active shell provides)
 */
export function createGatewayRuntime(params?: {
  anchor?: LocationAnchor | null;
  hostShell?: HostShellManifest | null;
}) {
  const config = readWorkspaceConfig();
  const pluginConfigs = { ...config.plugins };

  // If a Host Shell declares its supported clientCapabilities, disable client sensor plugins
  // that this particular shell physically does not provide (e.g. a CLI or IM Bot shell has no GPS).
  const hostShell = params?.hostShell;
  if (hostShell) {
    const supported = new Set(hostShell.clientCapabilities);
    for (const p of BUILTIN_PLUGINS) {
      if (
        p.manifest.runtime === "client" &&
        p.manifest.authMode === "device_permission" &&
        !supported.has(p.manifest.id)
      ) {
        pluginConfigs[p.manifest.id] = {
          ...(pluginConfigs[p.manifest.id] || { settings: {} }),
          enabled: false,
        };
      }
    }
  }

  const registry = new PluginRegistry({
    llm: config.llm,
    pluginConfigs,
    anchor: params?.anchor,
    readTasteProfile,
    appendTasteProfile,
  });

  registry.registerMany(BUILTIN_PLUGINS);

  return { config, registry };
}
