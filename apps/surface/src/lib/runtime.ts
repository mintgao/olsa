import { PluginRegistry, type LocationAnchor } from "@olsa/core";
import { BUILTIN_PLUGINS } from "@olsa/plugins-builtin";
import {
  appendTasteProfile,
  readTasteProfile,
  readWorkspaceConfig,
} from "./storage";

/**
 * Single clean wiring point between OLSA Core (`@olsa/core`),
 * Built-in/Community Plugins (`@olsa/plugins-builtin`), and Surface local storage.
 */
export function createOlsaRuntime(anchor?: LocationAnchor | null) {
  const config = readWorkspaceConfig();
  const registry = new PluginRegistry({
    llm: config.llm,
    pluginConfigs: config.plugins,
    anchor,
    readTasteProfile,
    appendTasteProfile,
  });

  registry.registerMany(BUILTIN_PLUGINS);

  return { config, registry };
}
