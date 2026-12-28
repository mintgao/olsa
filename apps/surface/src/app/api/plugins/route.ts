import {
  KNOWN_CAPABILITY_CATALOG,
  probeStreamableHttpMcp,
  resolveAndProbeExternalExtension,
} from "@olsa/core";
import { unauthorizedResponse, verifyRequestAuth } from "@/lib/auth";
import { createOlsaRuntime } from "@/lib/runtime";
import {
  dismissCapabilityGap,
  getMaskedExternalExtensions,
  readCapabilityWishlist,
  readWorkspaceConfig,
  removeExternalExtension,
  removeWishlistEntry,
  resetDismissedGaps,
  toggleExternalExtension,
  updatePluginConfig,
  updateSurfaceSlotPreference,
  upsertExternalExtension,
} from "@/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = verifyRequestAuth(req);
  if (!auth.ok) return unauthorizedResponse();

  const { config, registry } = createOlsaRuntime();
  const plugins = registry.listStatuses();
  const communityRoadmap = KNOWN_CAPABILITY_CATALOG.filter(
    (c) => c.installKind === "community_roadmap"
  );

  return Response.json({
    ok: true,
    plugins,
    surface: config.surface,
    externalExtensions: getMaskedExternalExtensions(),
    communityRoadmap,
    dismissedGapIds: config.dismissedGapIds,
    wishlist: readCapabilityWishlist(),
  });
}

export async function POST(req: Request) {
  const auth = verifyRequestAuth(req);
  if (!auth.ok) return unauthorizedResponse();

  const body = (await req.json().catch(() => ({}))) as {
    action?:
      | "update_plugin"
      | "update_surface_slot"
      | "dismiss_gap"
      | "reset_dismissed_gaps"
      | "remove_wishlist"
      | "install_external"
      | "refresh_external"
      | "toggle_external"
      | "remove_external";
    pluginId?: string;
    slotId?: string;
    activePluginId?: string;
    enabled?: boolean;
    settings?: Record<string, string>;
    clearKeys?: string[];
    gapId?: string;
    // External MCP / Agent Plugin fields
    externalId?: string;
    sourceInput?: string;
    customName?: string;
    headers?: Record<string, string>;
    customSkillMarkdown?: string;
  };

  let installedExtensionId: string | undefined;

  try {
    if (body.action === "dismiss_gap" && body.gapId) {
      dismissCapabilityGap(body.gapId);
    } else if (body.action === "reset_dismissed_gaps") {
      resetDismissedGaps();
    } else if (body.action === "remove_wishlist" && body.gapId) {
      removeWishlistEntry(body.gapId);
    } else if (body.action === "update_surface_slot" && body.slotId) {
      updateSurfaceSlotPreference(body.slotId, {
        enabled: body.enabled,
        activePluginId: body.activePluginId,
      });
    } else if (body.action === "install_external" && body.sourceInput) {
      const resolved = await resolveAndProbeExternalExtension({
        sourceInput: body.sourceInput,
        customName: body.customName,
        headers: body.headers,
        customSkillMarkdown: body.customSkillMarkdown,
      });
      upsertExternalExtension(resolved);
      installedExtensionId = resolved.id;
    } else if (body.action === "refresh_external" && body.externalId) {
      const cfg = readWorkspaceConfig();
      const target = cfg.externalExtensions.find((e) => e.id === body.externalId);
      if (!target) {
        return Response.json({ error: "未找到对应外部扩展" }, { status: 404 });
      }
      if (target.sourceKind === "agent_plugin_github" && target.repoUrl) {
        const refreshed = await resolveAndProbeExternalExtension({
          sourceInput: target.repoUrl,
          customName: target.name,
          headers: target.headers,
        });
        upsertExternalExtension({
          ...refreshed,
          id: target.id,
          enabled: target.enabled,
        });
      } else {
        const probe = await probeStreamableHttpMcp({
          mcpUrl: target.mcpUrl,
          slug: target.slug,
          headers: target.headers,
        });
        upsertExternalExtension({
          ...target,
          serverName: probe.serverName || target.serverName,
          serverVersion: probe.serverVersion || target.serverVersion,
          tools: probe.tools,
          status: probe.status,
          statusMessage: probe.statusMessage,
          lastProbedAt: new Date().toISOString(),
        });
      }
    } else if (body.action === "toggle_external" && body.externalId) {
      toggleExternalExtension(body.externalId, Boolean(body.enabled));
    } else if (body.action === "remove_external" && body.externalId) {
      removeExternalExtension(body.externalId);
    } else if (body.pluginId) {
      updatePluginConfig(body.pluginId, {
        enabled: body.enabled,
        settings: body.settings,
        clearKeys: body.clearKeys,
      });
    } else {
      return Response.json(
        { error: "缺少 pluginId / slotId / externalId 或有效 action" },
        { status: 400 }
      );
    }
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : "操作失败" },
      { status: 400 }
    );
  }

  const { config, registry } = createOlsaRuntime();
  return Response.json({
    ok: true,
    installedExtensionId,
    plugins: registry.listStatuses(),
    surface: config.surface,
    externalExtensions: getMaskedExternalExtensions(),
    dismissedGapIds: config.dismissedGapIds,
    wishlist: readCapabilityWishlist(),
  });
}
