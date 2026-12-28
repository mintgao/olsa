import { execFile } from "node:child_process";
import os from "node:os";
import { promisify } from "node:util";
import QRCode from "qrcode";
import {
  KNOWN_CAPABILITY_CATALOG,
  detectRegion,
  probeStreamableHttpMcp,
  resolveAndProbeExternalExtension,
  runOlsaHarness,
  type DomainPrimitive,
  type GatewayHandshakeResponse,
  type HostShellManifest,
  type LLMConfig,
  type LLMProvider,
  type LocationAnchor,
  type SessionState,
  type StreamEvent,
} from "@olsa/core";
import { reverseGeocodeOpenSource } from "@olsa/plugins-builtin";
import {
  AUTH_COOKIE_NAME,
  getOrCreateAccessToken,
  isValidToken,
  unauthorizedResponse,
  verifyRequestAuth,
} from "./auth";
import { fetchProviderModels } from "./model-catalog";
import { createGatewayRuntime } from "./runtime";
import {
  dismissCapabilityGap,
  getMaskedExternalExtensions,
  getMaskedLLMConfig,
  readCapabilityWishlist,
  readMobileAccessInfo,
  readRegisteredShells,
  readTasteProfile,
  readWorkspaceConfig,
  recordCapabilityWishlist,
  recordHostShellHandshake,
  removeExternalExtension,
  removeWishlistEntry,
  resetDismissedGaps,
  toggleExternalExtension,
  updatePluginConfig,
  updateSurfaceSlotPreference,
  upsertExternalExtension,
  writeLLMConfig,
  writeTasteProfile,
} from "./storage";

const execFileAsync = promisify(execFile);

export const GATEWAY_VERSION = "0.3.0";
export const PROTOCOL_VERSION = "0.3" as const;
export const ALL_PRIMITIVES: DomainPrimitive[] = [
  "place",
  "offer",
  "route",
  "state",
  "gap",
];

function detectLanIp(): string | null {
  const ifaces = os.networkInterfaces();
  for (const list of Object.values(ifaces)) {
    for (const addr of list || []) {
      if (addr.family === "IPv4" && !addr.internal) {
        return addr.address;
      }
    }
  }
  return null;
}

export function withCorsHeaders(req: Request, res: Response): Response {
  const origin = req.headers.get("origin");
  if (!origin) return res;
  const headers = new Headers(res.headers);
  headers.set("Access-Control-Allow-Origin", origin);
  headers.set("Access-Control-Allow-Credentials", "true");
  headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  headers.set(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization, X-OLSA-Token, X-OLSA-Shell-Id"
  );
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

/* ---------------- /v1/handshake (Host Shell Registration) ---------------- */

export async function handleHandshakeGet(req: Request): Promise<Response> {
  const auth = verifyRequestAuth(req);
  if (!auth.ok) return unauthorizedResponse();

  const { config, registry } = createGatewayRuntime();
  const llm = getMaskedLLMConfig();
  const statuses = registry.listStatuses();

  return Response.json({
    ok: true,
    gatewayVersion: GATEWAY_VERSION,
    protocolVersion: PROTOCOL_VERSION,
    llmConfigured: llm.hasApiKey,
    llmModel: llm.model,
    primitives: ALL_PRIMITIVES,
    activeServerPluginsCount: statuses.filter(
      (s) => s.ready && (s.manifest.runtime || "server") === "server"
    ).length,
    externalExtensionsCount: config.externalExtensions.filter(
      (e) => e.enabled && e.status === "ready"
    ).length,
    connectedShells: readRegisteredShells(),
  });
}

export async function handleHandshakePost(req: Request): Promise<Response> {
  const auth = verifyRequestAuth(req);
  if (!auth.ok) return unauthorizedResponse();

  const body = (await req.json().catch(() => ({}))) as {
    shell?: Partial<HostShellManifest>;
  };

  const incoming = body.shell;
  if (!incoming?.id || !incoming?.name || !incoming?.platform) {
    return Response.json(
      { ok: false, error: "握手失败：shell 清单缺少 id / name / platform" },
      { status: 400 }
    );
  }

  const normalizedShell: HostShellManifest = {
    id: String(incoming.id).trim().slice(0, 64),
    name: String(incoming.name).trim().slice(0, 64),
    version: String(incoming.version || "0.1.0").trim().slice(0, 24),
    platform: incoming.platform,
    protocolVersion: PROTOCOL_VERSION,
    supportedPrimitives: Array.isArray(incoming.supportedPrimitives)
      ? incoming.supportedPrimitives.filter((p): p is DomainPrimitive =>
          ALL_PRIMITIVES.includes(p)
        )
      : [],
    activeSurfaceSlots: Array.isArray(incoming.activeSurfaceSlots)
      ? incoming.activeSurfaceSlots.map(String)
      : undefined,
    clientCapabilities: Array.isArray(incoming.clientCapabilities)
      ? incoming.clientCapabilities.map(String)
      : [],
    renderHints: incoming.renderHints,
  };

  const connectedShells = recordHostShellHandshake(normalizedShell);
  const { config, registry } = createGatewayRuntime({ hostShell: normalizedShell });
  const llm = getMaskedLLMConfig();
  const statuses = registry.listStatuses();

  const activeClientCapabilities = statuses
    .filter(
      (s) =>
        s.manifest.runtime === "client" &&
        s.enabled &&
        (normalizedShell.clientCapabilities.includes(s.manifest.id) ||
          s.manifest.authMode !== "device_permission")
    )
    .map((s) => s.manifest.id);

  const payload: GatewayHandshakeResponse = {
    ok: true,
    gatewayVersion: GATEWAY_VERSION,
    protocolVersion: PROTOCOL_VERSION,
    shellAccepted: normalizedShell,
    llmConfigured: llm.hasApiKey,
    llmModel: llm.model,
    primitives: ALL_PRIMITIVES,
    activeServerPluginsCount: statuses.filter(
      (s) => s.ready && (s.manifest.runtime || "server") === "server"
    ).length,
    activeClientCapabilities,
    externalExtensionsCount: config.externalExtensions.filter(
      (e) => e.enabled && e.status === "ready"
    ).length,
    connectedShells,
  };

  return Response.json(payload);
}

/* ---------------- /v1/health ---------------- */

export async function handleHealthGet(req: Request): Promise<Response> {
  const auth = verifyRequestAuth(req);
  if (!auth.ok) return unauthorizedResponse();

  const { registry } = createGatewayRuntime();
  const llm = getMaskedLLMConfig();
  const plugins = registry.listStatuses();
  const activeCount = plugins.filter((p) => p.ready).length;

  return Response.json({
    ok: true,
    app: "OLSA",
    codename: "Project Beijing",
    gatewayVersion: GATEWAY_VERSION,
    protocolVersion: PROTOCOL_VERSION,
    llmConfigured: llm.hasApiKey,
    llmModel: llm.model,
    llmBaseUrl: llm.baseUrl,
    activePluginCount: activeCount,
    totalPluginCount: plugins.length,
    connectedShells: readRegisteredShells(),
    plugins,
  });
}

/* ---------------- /v1/chat (NDJSON Primitive Stream) ---------------- */

export async function handleChatPost(req: Request): Promise<Response> {
  const auth = verifyRequestAuth(req);
  if (!auth.ok) return unauthorizedResponse();

  const body = (await req.json().catch(() => ({}))) as {
    messages?: Array<{ role: "user" | "assistant"; content: string }>;
    anchor?: LocationAnchor | null;
    sessionState?: SessionState | null;
    hostShell?: HostShellManifest | null;
  };

  if (!Array.isArray(body.messages) || body.messages.length === 0) {
    return Response.json({ error: "messages 不能为空" }, { status: 400 });
  }

  if (body.hostShell?.id && body.hostShell?.name && body.hostShell?.platform) {
    recordHostShellHandshake(body.hostShell);
  }

  const { config, registry } = createGatewayRuntime({
    anchor: body.anchor,
    hostShell: body.hostShell,
  });
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const emit = (event: StreamEvent) => {
        controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
      };
      try {
        await runOlsaHarness({
          llm: config.llm,
          registry,
          externalExtensions: config.externalExtensions,
          hostShell: body.hostShell,
          history: body.messages!,
          anchor: body.anchor,
          sessionState: body.sessionState,
          dismissedGapIds: config.dismissedGapIds,
          enableSemanticReflection: true,
          onWishlistCaptured: (suggestions, q) => {
            recordCapabilityWishlist(suggestions, q);
          },
          emit,
        });
      } catch (err) {
        emit({
          type: "error",
          message: err instanceof Error ? err.message : "OLSA Harness 执行异常",
        });
        emit({ type: "done" });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
    },
  });
}

/* ---------------- /v1/plugins ---------------- */

export async function handlePluginsGet(req: Request): Promise<Response> {
  const auth = verifyRequestAuth(req);
  if (!auth.ok) return unauthorizedResponse();

  const { config, registry } = createGatewayRuntime();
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
    connectedShells: readRegisteredShells(),
  });
}

export async function handlePluginsPost(req: Request): Promise<Response> {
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

  const { config, registry } = createGatewayRuntime();
  return Response.json({
    ok: true,
    installedExtensionId,
    plugins: registry.listStatuses(),
    surface: config.surface,
    externalExtensions: getMaskedExternalExtensions(),
    dismissedGapIds: config.dismissedGapIds,
    wishlist: readCapabilityWishlist(),
    connectedShells: readRegisteredShells(),
  });
}

/* ---------------- /v1/config ---------------- */

export async function handleConfigGet(req: Request): Promise<Response> {
  const auth = verifyRequestAuth(req);
  if (!auth.ok) return unauthorizedResponse();
  return Response.json({ llm: getMaskedLLMConfig() });
}

export async function handleConfigPost(req: Request): Promise<Response> {
  const auth = verifyRequestAuth(req);
  if (!auth.ok) return unauthorizedResponse();

  const body = (await req.json().catch(() => ({}))) as {
    llm?: Partial<LLMConfig>;
  };

  if (!body.llm) {
    return Response.json({ error: "缺少 llm 配置对象" }, { status: 400 });
  }

  writeLLMConfig(body.llm);
  return Response.json({ ok: true, llm: getMaskedLLMConfig() });
}

/* ---------------- /v1/models ---------------- */

export async function handleModelsPost(req: Request): Promise<Response> {
  const auth = verifyRequestAuth(req);
  if (!auth.ok) return unauthorizedResponse();

  const body = (await req.json().catch(() => ({}))) as {
    provider?: LLMProvider;
    baseUrl?: string;
    apiKey?: string;
  };

  const saved = readWorkspaceConfig();
  const provider = body.provider || saved.llm.provider;
  const baseUrl = (body.baseUrl ?? saved.llm.baseUrl).trim();
  const apiKey = body.apiKey?.trim() || saved.llm.apiKey || undefined;

  try {
    const { models, recommendedId } = await fetchProviderModels({
      provider,
      baseUrl,
      apiKey,
    });
    return Response.json({ ok: true, models, recommendedId });
  } catch (err) {
    return Response.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "模型列表拉取失败",
        models: [],
      },
      { status: 502 }
    );
  }
}

/* ---------------- /v1/geocode ---------------- */

export async function handleGeocodePost(req: Request): Promise<Response> {
  const auth = verifyRequestAuth(req);
  if (!auth.ok) return unauthorizedResponse();

  const body = (await req.json().catch(() => ({}))) as {
    query?: string;
    lat?: number;
    lng?: number;
  };

  const { config, registry } = createGatewayRuntime();

  if (typeof body.lat === "number" && typeof body.lng === "number") {
    const amapKey = config.plugins["olsa.geo.amap"]?.enabled
      ? config.plugins["olsa.geo.amap"]?.settings?.apiKey
      : undefined;
    const label = await reverseGeocodeOpenSource(body.lat, body.lng, amapKey);
    return Response.json({ ok: true, lat: body.lat, lng: body.lng, label });
  }

  if (body.query?.trim()) {
    const region = detectRegion(body.query);
    const geoPlugins = registry.resolveGeo(region);
    for (const { plugin, ctx } of geoPlugins) {
      if (!plugin.geocode) continue;
      const res = await plugin.geocode(body.query.trim(), ctx);
      if (res) {
        return Response.json({ ok: true, ...res, providerId: plugin.manifest.id });
      }
    }
    return Response.json(
      { ok: false, error: "未找到对应位置，请尝试写清城市与商圈名" },
      { status: 404 }
    );
  }

  return Response.json({ ok: false, error: "请提供 query 或 lat/lng" }, { status: 400 });
}

/* ---------------- /v1/hotel-recompare ---------------- */

export async function handleHotelRecomparePost(req: Request): Promise<Response> {
  const auth = verifyRequestAuth(req);
  if (!auth.ok) return unauthorizedResponse();

  const body = (await req.json().catch(() => ({}))) as {
    hotelName?: string;
    city?: string;
    checkIn?: string;
    checkOut?: string;
    adults?: number;
    roomPreference?: string;
  };

  if (!body.hotelName || !body.city) {
    return Response.json({ error: "缺少 hotelName 或 city" }, { status: 400 });
  }

  const { registry } = createGatewayRuntime();
  const region = detectRegion(`${body.city} ${body.hotelName}`);
  const geoFn = async (q: string) => {
    for (const { plugin, ctx } of registry.resolveGeo(region)) {
      if (!plugin.geocode) continue;
      const r = await plugin.geocode(q, ctx);
      if (r) return r;
    }
    return null;
  };

  for (const { plugin, ctx } of registry.resolveHotelCommerce(region)) {
    const res = await plugin.compareHotel(
      {
        hotelName: body.hotelName,
        city: body.city,
        checkIn: body.checkIn,
        checkOut: body.checkOut,
        adults: body.adults,
        roomPreference: body.roomPreference,
        replacePrevious: true,
      },
      ctx,
      geoFn
    );
    if (res.card) {
      return Response.json({ ok: true, card: res.card, summaryText: res.summaryText });
    }
  }

  return Response.json({ ok: false, error: "未能刷新酒店比价" }, { status: 404 });
}

/* ---------------- /v1/profile ---------------- */

export async function handleProfileGet(req: Request): Promise<Response> {
  const auth = verifyRequestAuth(req);
  if (!auth.ok) return unauthorizedResponse();
  return Response.json({ content: readTasteProfile() });
}

export async function handleProfilePost(req: Request): Promise<Response> {
  const auth = verifyRequestAuth(req);
  if (!auth.ok) return unauthorizedResponse();

  const body = (await req.json().catch(() => ({}))) as { content?: string };
  if (typeof body.content !== "string") {
    return Response.json({ error: "缺少 content 字段" }, { status: 400 });
  }
  const saved = writeTasteProfile(body.content);
  return Response.json({ ok: true, content: saved });
}

/* ---------------- /v1/mobile-access ---------------- */

export async function handleMobileAccessGet(req: Request): Promise<Response> {
  const auth = verifyRequestAuth(req);
  if (!auth.ok) return unauthorizedResponse();

  const saved = readMobileAccessInfo();
  const token = getOrCreateAccessToken();
  const lanIp = detectLanIp();
  const webLanUrl = lanIp
    ? `http://${lanIp}:3099/?token=${encodeURIComponent(token)}`
    : null;
  const gatewayPort = process.env.OLSA_GATEWAY_PORT || "3098";
  const gatewayLanUrl = lanIp
    ? `http://${lanIp}:${gatewayPort}`
    : `http://127.0.0.1:${gatewayPort}`;

  const targetUrl =
    saved.url || webLanUrl || `http://127.0.0.1:3099/?token=${encodeURIComponent(token)}`;
  const qrSvg =
    saved.qrSvg ||
    (await QRCode.toString(targetUrl, {
      type: "svg",
      margin: 1,
      width: 220,
      color: { dark: "#09090b", light: "#ffffff" },
    }));

  return Response.json({
    ok: true,
    url: targetUrl,
    lanUrl: webLanUrl,
    gatewayUrl: gatewayLanUrl,
    qrSvg,
  });
}

/* ---------------- /v1/auth & /v1/browser-handoff ---------------- */

export async function handleAuthPost(req: Request): Promise<Response> {
  const body = (await req.json().catch(() => ({}))) as { token?: string };
  if (!isValidToken(body.token)) {
    return Response.json({ ok: false, error: "无效访问令牌" }, { status: 401 });
  }
  return new Response(JSON.stringify({ ok: true }), {
    headers: {
      "Content-Type": "application/json",
      "Set-Cookie": `${AUTH_COOKIE_NAME}=${encodeURIComponent(
        body.token!
      )}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`,
    },
  });
}

export async function handleBrowserHandoffPost(req: Request): Promise<Response> {
  const auth = verifyRequestAuth(req);
  if (!auth.ok) return unauthorizedResponse();

  const body = (await req.json().catch(() => ({}))) as { url?: string };
  const rawUrl = (body.url || "").trim();

  if (!rawUrl || (!rawUrl.startsWith("https://") && !rawUrl.startsWith("http://"))) {
    return Response.json({ error: "仅允许打开合法的 http/https 链接" }, { status: 400 });
  }

  try {
    await execFileAsync("open", ["-a", "Google Chrome", rawUrl], { timeout: 5000 });
    return Response.json({
      ok: true,
      message: "已在本机 Google Chrome 打开（复用已登录会员态）",
    });
  } catch {
    try {
      await execFileAsync("open", [rawUrl], { timeout: 5000 });
      return Response.json({ ok: true, message: "已在本机默认浏览器打开" });
    } catch {
      return Response.json(
        { error: "无法在本机唤起浏览器，请直接在当前页面点开链接" },
        { status: 500 }
      );
    }
  }
}

/* ---------------- Unified Standalone HTTP Router ---------------- */

export async function routeGatewayRequest(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") {
    return withCorsHeaders(req, new Response(null, { status: 204 }));
  }

  const pathname = new URL(req.url).pathname.replace(/\/+$/, "");
  const normalized = pathname.replace(/^\/(v1|api)\//, "/");
  let res: Response;

  if (normalized === "/handshake" && req.method === "GET") {
    res = await handleHandshakeGet(req);
  } else if (normalized === "/handshake" && req.method === "POST") {
    res = await handleHandshakePost(req);
  } else if ((normalized === "/health" || normalized === "") && req.method === "GET") {
    res = await handleHealthGet(req);
  } else if (normalized === "/chat" && req.method === "POST") {
    res = await handleChatPost(req);
  } else if (normalized === "/plugins" && req.method === "GET") {
    res = await handlePluginsGet(req);
  } else if (normalized === "/plugins" && req.method === "POST") {
    res = await handlePluginsPost(req);
  } else if (normalized === "/config" && req.method === "GET") {
    res = await handleConfigGet(req);
  } else if (normalized === "/config" && req.method === "POST") {
    res = await handleConfigPost(req);
  } else if (normalized === "/models" && req.method === "POST") {
    res = await handleModelsPost(req);
  } else if (normalized === "/geocode" && req.method === "POST") {
    res = await handleGeocodePost(req);
  } else if (normalized === "/hotel-recompare" && req.method === "POST") {
    res = await handleHotelRecomparePost(req);
  } else if (normalized === "/profile" && req.method === "GET") {
    res = await handleProfileGet(req);
  } else if (normalized === "/profile" && req.method === "POST") {
    res = await handleProfilePost(req);
  } else if (normalized === "/mobile-access" && req.method === "GET") {
    res = await handleMobileAccessGet(req);
  } else if (normalized === "/auth" && req.method === "POST") {
    res = await handleAuthPost(req);
  } else if (normalized === "/browser-handoff" && req.method === "POST") {
    res = await handleBrowserHandoffPost(req);
  } else {
    res = Response.json(
      { ok: false, error: `Unknown OLSA Gateway route: ${req.method} ${pathname}` },
      { status: 404 }
    );
  }

  return withCorsHeaders(req, res);
}
