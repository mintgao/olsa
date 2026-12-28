"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Blocks,
  Check,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FileText,
  Globe,
  LayoutGrid,
  Loader2,
  Lock,
  PlugZap,
  Plus,
  Radar,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import type {
  CapabilitySlot,
  CapabilityWishlistEntry,
  ExternalExtensionStatusView,
  HostShellManifest,
  PluginStatusView,
  RegisteredShellRecord,
  SurfaceSlotPreference,
} from "@olsa/core";
import {
  SURFACE_SLOT_DEFINITIONS,
  getEffectiveSurfacePrefs,
  getPluginsForSurfaceSlot,
} from "@/plugins/registry";
import type { SurfaceSlotId } from "@/plugins/types";
import {
  gatewayFetch,
  performShellHandshake,
  readGatewayConnection,
  writeGatewayConnection,
} from "@/shell/gateway-client";

const SLOT_META: Array<{
  slot: CapabilitySlot;
  title: string;
  subtitle: string;
}> = [
  { slot: "geo", title: "1 · 地点与坐标（Geo）", subtitle: "决定国内/海外找店的精确坐标、营业状态与评分门槛" },
  { slot: "reviews", title: "2 · 口碑与避雷（Reviews）", subtitle: "决定正反两面评价、排队时长与真实食客槽点深度" },
  { slot: "commerce.hotel", title: "3 · 酒店比价与交易（Commerce）", subtitle: "决定直出含税总价、最低可退识别与登录态边界" },
  { slot: "context", title: "4 · 个人上下文与品味（Context）", subtitle: "决定推荐是否贴合你的常旅客会籍、雷区与社媒收藏审美" },
  { slot: "routing", title: "5 · 空间路线与天气（Routing）", subtitle: "防折返路线重排、实测步行/驾车耗时与每日天气" },
  { slot: "reality", title: "6 · 实时实况核验（Reality）", subtitle: "当前天气、日落时间与官网结构化营业核验" },
];

const SLOT_PRIMITIVE_FALLBACK: Record<CapabilitySlot, string> = {
  geo: "Place",
  reviews: "Place",
  "commerce.hotel": "Offer",
  routing: "Route",
  context: "State",
  reality: "Route",
};

function primitiveBadgeClass(p: string): string {
  switch (p) {
    case "Place":
    case "Offer":
      return "border-[#FF4D2A]/35 bg-[#FF4D2A]/10 text-[#FF866B]";
    case "Route":
    case "State":
      return "border-zinc-700 bg-zinc-900 text-zinc-200";
    default:
      return "border-zinc-800 bg-zinc-950 text-zinc-400";
  }
}

function tierBadge(tier: PluginStatusView["manifest"]["tier"]) {
  if (tier === "personal_auth") {
    return { text: "个人私域", cls: "bg-zinc-800 text-zinc-100 border-zinc-700" };
  }
  if (tier === "enhanced") {
    return { text: "增强能力", cls: "bg-[#FF4D2A]/12 text-[#FF866B] border-[#FF4D2A]/35" };
  }
  return { text: "免 Key 兜底", cls: "bg-zinc-900 text-zinc-400 border-zinc-800" };
}

interface CapabilitiesHubDrawerProps {
  open: boolean;
  focusPluginId?: string | null;
  focusWishlist?: boolean;
  initialTab?: "core" | "external" | "surface";
  plugins: PluginStatusView[];
  externalExtensions: ExternalExtensionStatusView[];
  surfacePrefs: Record<string, SurfaceSlotPreference>;
  hostShellManifest: HostShellManifest;
  gatewayVersion?: string;
  connectedShells: RegisteredShellRecord[];
  wishlist: CapabilityWishlistEntry[];
  dismissedGapCount: number;
  onClose: () => void;
  onGatewayChanged?: () => void;
  onPluginsUpdated: (
    nextPlugins: PluginStatusView[],
    nextDismissed?: string[],
    nextWishlist?: CapabilityWishlistEntry[],
    nextSurface?: Record<string, SurfaceSlotPreference>,
    nextExternal?: ExternalExtensionStatusView[]
  ) => void;
}

export default function CapabilitiesHubDrawer({
  open,
  focusPluginId,
  focusWishlist,
  initialTab = "core",
  plugins,
  externalExtensions,
  surfacePrefs,
  hostShellManifest,
  gatewayVersion,
  connectedShells,
  wishlist,
  dismissedGapCount,
  onClose,
  onGatewayChanged,
  onPluginsUpdated,
}: CapabilitiesHubDrawerProps) {
  const [hubTab, setHubTab] = useState<"core" | "external" | "surface">(initialTab);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Record<string, string>>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [slotFilter, setSlotFilter] = useState<CapabilitySlot | "all" | "wishlist">("all");
  const itemRefs = useRef<Record<string, HTMLDivElement | null>>({});

  // External MCP / Agent Plugin importer states
  const [extSourceInput, setExtSourceInput] = useState("");
  const [extCustomName, setExtCustomName] = useState("");
  const [extAuthHeader, setExtAuthHeader] = useState("");
  const [extSkillInput, setExtSkillInput] = useState("");
  const [extAdvancedOpen, setExtAdvancedOpen] = useState(false);
  const [extInstalling, setExtInstalling] = useState(false);
  const [extFeedback, setExtFeedback] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);
  const [expandedExtDetailId, setExpandedExtDetailId] = useState<string | null>(null);

  // Gateway endpoint switcher (proves Web Surface is a pluggable Host Shell)
  const [gwEditorOpen, setGwEditorOpen] = useState(false);
  const [gwUrlDraft, setGwUrlDraft] = useState("");
  const [gwTokenDraft, setGwTokenDraft] = useState("");
  const [gwTesting, setGwTesting] = useState(false);
  const [gwFeedback, setGwFeedback] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    const saved = readGatewayConnection();
    setGwUrlDraft(saved.baseUrl);
    setGwTokenDraft(saved.token);
    setGwFeedback(null);
  }, [open]);

  const handleSaveGatewayConnection = async (clearToEmbedded = false) => {
    const nextCfg = clearToEmbedded
      ? { baseUrl: "", token: "" }
      : { baseUrl: gwUrlDraft.trim(), token: gwTokenDraft.trim() };
    setGwTesting(true);
    setGwFeedback(null);
    try {
      const hs = await performShellHandshake(hostShellManifest, nextCfg);
      writeGatewayConnection(nextCfg);
      setGwUrlDraft(nextCfg.baseUrl);
      setGwTokenDraft(nextCfg.token);
      setGwFeedback({
        kind: "ok",
        text: `握手成功：已接入 OLSA Gateway v${hs.gatewayVersion}（${
          nextCfg.baseUrl || "内置同源网关"
        }）`,
      });
      onGatewayChanged?.();
    } catch (err) {
      setGwFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "网关握手失败，请检查地址与端口",
      });
    } finally {
      setGwTesting(false);
    }
  };

  const effectiveSurface = useMemo(
    () => getEffectiveSurfacePrefs(surfacePrefs),
    [surfacePrefs]
  );

  const enabledSurfaceCount = useMemo(
    () => Object.values(effectiveSurface).filter((s) => s.enabled).length,
    [effectiveSurface]
  );

  const readyExternalCount = useMemo(
    () =>
      externalExtensions.filter((e) => e.enabled && e.status === "ready").length,
    [externalExtensions]
  );

  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    // Seed non-secret field values into drafts whenever plugins refresh
    const nextDrafts: Record<string, Record<string, string>> = {};
    for (const p of plugins) {
      const fMap: Record<string, string> = {};
      for (const f of p.manifest.configFields || []) {
        const cur = p.fieldValues[f.key];
        fMap[f.key] = f.type === "secret" ? "" : cur?.plainValue || "";
      }
      nextDrafts[p.manifest.id] = fMap;
    }
    setDrafts(nextDrafts);

    const justOpened = !wasOpenRef.current;
    wasOpenRef.current = true;

    if (focusWishlist) {
      setHubTab("core");
      setSlotFilter("wishlist");
      setExpandedId(null);
    } else if (focusPluginId) {
      setHubTab("core");
      const target = plugins.find((p) => p.manifest.id === focusPluginId);
      setSlotFilter(target ? target.manifest.slot : "all");
      setExpandedId(focusPluginId);
      setTimeout(() => {
        itemRefs.current[focusPluginId]?.scrollIntoView({
          behavior: "smooth",
          block: "nearest",
        });
      }, 240);
    } else if (justOpened) {
      // Only initialize tab/filter on drawer open — never hijack user's active tab when saving/installing!
      setHubTab(initialTab);
      setSlotFilter("all");
    }
  }, [open, focusPluginId, focusWishlist, initialTab, plugins]);

  const activeCount = useMemo(() => plugins.filter((p) => p.ready).length, [plugins]);

  if (!open) return null;

  const togglePlugin = async (plugin: PluginStatusView) => {
    setSavingId(plugin.manifest.id);
    try {
      const res = await gatewayFetch("plugins", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_plugin",
          pluginId: plugin.manifest.id,
          enabled: !plugin.enabled,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        plugins?: PluginStatusView[];
        dismissedGapIds?: string[];
      };
      if (data.ok && data.plugins) {
        onPluginsUpdated(data.plugins, data.dismissedGapIds || []);
      }
    } finally {
      setSavingId(null);
    }
  };

  const savePluginSettings = async (plugin: PluginStatusView) => {
    const pluginId = plugin.manifest.id;
    const rawDraft = drafts[pluginId] || {};
    const settingsPayload: Record<string, string> = {};

    for (const field of plugin.manifest.configFields || []) {
      const val = rawDraft[field.key] ?? "";
      if (field.type === "secret") {
        // Only send non-empty secret to avoid overwriting existing secret
        if (val.trim()) settingsPayload[field.key] = val.trim();
      } else {
        settingsPayload[field.key] = val;
      }
    }

    setSavingId(pluginId);
    try {
      const res = await gatewayFetch("plugins", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_plugin",
          pluginId,
          enabled: true,
          settings: settingsPayload,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        plugins?: PluginStatusView[];
        dismissedGapIds?: string[];
      };
      if (data.ok && data.plugins) {
        onPluginsUpdated(data.plugins, data.dismissedGapIds || []);
        setSavedId(pluginId);
        // Clear secret inputs after save
        setDrafts((prev) => {
          const updated = { ...(prev[pluginId] || {}) };
          for (const field of plugin.manifest.configFields || []) {
            if (field.type === "secret") updated[field.key] = "";
          }
          return { ...prev, [pluginId]: updated };
        });
        setTimeout(() => setSavedId(null), 1800);
      }
    } finally {
      setSavingId(null);
    }
  };

  const clearSecretField = async (pluginId: string, fieldKey: string) => {
    setSavingId(pluginId);
    try {
      const res = await gatewayFetch("plugins", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_plugin",
          pluginId,
          clearKeys: [fieldKey],
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        plugins?: PluginStatusView[];
        dismissedGapIds?: string[];
      };
      if (data.ok && data.plugins) {
        onPluginsUpdated(data.plugins, data.dismissedGapIds || []);
      }
    } finally {
      setSavingId(null);
    }
  };

  const handleResetDismissed = async () => {
    const res = await gatewayFetch("/v1/plugins", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "reset_dismissed_gaps" }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      plugins?: PluginStatusView[];
      dismissedGapIds?: string[];
      wishlist?: CapabilityWishlistEntry[];
    };
    if (data.ok && data.plugins) {
      onPluginsUpdated(data.plugins, data.dismissedGapIds || [], data.wishlist);
    }
  };

  const handleRemoveWishlist = async (gapId: string) => {
    const res = await gatewayFetch("/v1/plugins", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "remove_wishlist", gapId }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      plugins?: PluginStatusView[];
      dismissedGapIds?: string[];
      wishlist?: CapabilityWishlistEntry[];
    };
    if (data.ok && data.plugins) {
      onPluginsUpdated(data.plugins, data.dismissedGapIds || [], data.wishlist);
    }
  };

  const handleUpdateSurfaceSlot = async (
    slotId: SurfaceSlotId,
    patch: Partial<SurfaceSlotPreference>
  ) => {
    const cur = effectiveSurface[slotId];
    const optimistic: Record<string, SurfaceSlotPreference> = {
      ...surfacePrefs,
      [slotId]: {
        enabled: patch.enabled ?? cur.enabled,
        activePluginId: patch.activePluginId ?? cur.activePluginId,
      },
    };
    // Instant live hot-swap in chat UI before server ack!
    onPluginsUpdated(plugins, undefined, wishlist, optimistic);

    setSavingId(slotId);
    try {
      const res = await gatewayFetch("plugins", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_surface_slot",
          slotId,
          enabled: patch.enabled,
          activePluginId: patch.activePluginId,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        plugins?: PluginStatusView[];
        dismissedGapIds?: string[];
        wishlist?: CapabilityWishlistEntry[];
        surface?: Record<string, SurfaceSlotPreference>;
      };
      if (data.ok && data.plugins) {
        onPluginsUpdated(
          data.plugins,
          data.dismissedGapIds || [],
          data.wishlist,
          data.surface
        );
      }
    } finally {
      setSavingId(null);
    }
  };

  const handleInstallExternal = async (overrideSource?: string) => {
    const source = (overrideSource ?? extSourceInput).trim();
    if (!source || extInstalling) return;

    setExtInstalling(true);
    setExtFeedback(null);
    try {
      const headers: Record<string, string> = {};
      if (extAuthHeader.trim()) {
        const trimmed = extAuthHeader.trim();
        const colonIdx = trimmed.indexOf(":");
        if (colonIdx > 0 && !trimmed.toLowerCase().startsWith("bearer ")) {
          const hk = trimmed.slice(0, colonIdx).trim();
          const hv = trimmed.slice(colonIdx + 1).trim();
          if (hk && hv) headers[hk] = hv;
        } else {
          headers["Authorization"] = trimmed.toLowerCase().startsWith("bearer ")
            ? trimmed
            : `Bearer ${trimmed}`;
        }
      }

      const res = await gatewayFetch("plugins", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "install_external",
          sourceInput: source,
          customName: extCustomName.trim() || undefined,
          headers: Object.keys(headers).length > 0 ? headers : undefined,
          customSkillMarkdown: extSkillInput.trim() || undefined,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        installedExtensionId?: string;
        plugins?: PluginStatusView[];
        dismissedGapIds?: string[];
        wishlist?: CapabilityWishlistEntry[];
        surface?: Record<string, SurfaceSlotPreference>;
        externalExtensions?: ExternalExtensionStatusView[];
      };

      if (!res.ok || !data.ok) {
        setExtFeedback({ kind: "error", text: data.error || "接入失败，请检查地址。" });
        return;
      }

      if (data.plugins) {
        onPluginsUpdated(
          data.plugins,
          data.dismissedGapIds,
          data.wishlist,
          data.surface,
          data.externalExtensions
        );
      }

      const added = data.externalExtensions?.find(
        (e) => e.id === data.installedExtensionId
      );
      setExtFeedback({
        kind: "ok",
        text: added
          ? `已接入「${added.name}」：${added.statusMessage || added.status}`
          : "已成功接入外部 MCP 扩展。",
      });
      setExtSourceInput("");
      setExtCustomName("");
      setExtAuthHeader("");
      setExtSkillInput("");
      setExtAdvancedOpen(false);
      if (added) setExpandedExtDetailId(added.id);
    } catch (err) {
      setExtFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "网络异常，接入失败。",
      });
    } finally {
      setExtInstalling(false);
    }
  };

  const handleExternalAction = async (
    action: "refresh_external" | "toggle_external" | "remove_external",
    externalId: string,
    enabled?: boolean
  ) => {
    setSavingId(externalId);
    setExtFeedback(null);
    try {
      const res = await gatewayFetch("plugins", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, externalId, enabled }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        plugins?: PluginStatusView[];
        dismissedGapIds?: string[];
        wishlist?: CapabilityWishlistEntry[];
        surface?: Record<string, SurfaceSlotPreference>;
        externalExtensions?: ExternalExtensionStatusView[];
      };
      if (data.ok && data.plugins) {
        onPluginsUpdated(
          data.plugins,
          data.dismissedGapIds,
          data.wishlist,
          data.surface,
          data.externalExtensions
        );
      } else if (data.error) {
        setExtFeedback({ kind: "error", text: data.error });
      }
    } finally {
      setSavingId(null);
    }
  };

  const visibleSlots =
    slotFilter === "wishlist"
      ? []
      : slotFilter === "all"
      ? SLOT_META
      : SLOT_META.filter((s) => s.slot === slotFilter);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-sm">
      <div className="animate-sheet-up flex max-h-[90vh] w-full max-w-lg flex-col rounded-t-3xl border border-zinc-800 bg-[#111114] shadow-2xl">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-zinc-800/80 px-4 pb-3 pt-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-zinc-800 bg-[#09090B]">
              <svg viewBox="0 0 128 128" className="h-5 w-5" fill="none">
                <rect x="44" y="20" width="60" height="18" rx="9" fill="#FF4D2A" />
                <rect x="90" y="46" width="18" height="60" rx="9" fill="#FAFAFA" />
                <rect x="24" y="90" width="60" height="18" rx="9" fill="#FAFAFA" />
                <rect x="20" y="22" width="18" height="60" rx="9" fill="#A1A1AA" />
              </svg>
            </div>
            <div>
              <h2 className="text-[15px] font-semibold tracking-tight text-zinc-50">
                OLSA 插件与插槽中心
              </h2>
              <p className="font-mono text-[10px] text-zinc-500">
                内核 {activeCount}/{plugins.length} · 外部 MCP {readyExternalCount}/{externalExtensions.length} · 界面 {enabledSurfaceCount}/{SURFACE_SLOT_DEFINITIONS.length}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-300 hover:border-zinc-600"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Triple Layer Tab Bar: Core Slots | External Open MCP | Surface UI */}
        <div className="grid shrink-0 grid-cols-3 gap-1.5 border-b border-zinc-800/80 bg-[#09090B] px-4 py-2">
          <button
            type="button"
            onClick={() => setHubTab("core")}
            className={`flex items-center justify-center gap-1 rounded-xl px-2 py-1.5 text-[11.5px] font-semibold transition-colors ${
              hubTab === "core"
                ? "bg-[#FAFAFA] text-[#09090B]"
                : "bg-zinc-900 text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Blocks className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">内核 ({activeCount}/{plugins.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setHubTab("external")}
            className={`flex items-center justify-center gap-1 rounded-xl px-2 py-1.5 text-[11.5px] font-semibold transition-colors ${
              hubTab === "external"
                ? "bg-[#FAFAFA] text-[#09090B]"
                : "bg-zinc-900 text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <PlugZap className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">外部 MCP ({externalExtensions.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setHubTab("surface")}
            className={`flex items-center justify-center gap-1 rounded-xl px-2 py-1.5 text-[11.5px] font-semibold transition-colors ${
              hubTab === "surface"
                ? "bg-[#FAFAFA] text-[#09090B]"
                : "bg-zinc-900 text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">界面 ({enabledSurfaceCount}/{SURFACE_SLOT_DEFINITIONS.length})</span>
          </button>
        </div>

        {/* Slot Filter Pills (Core Tab Only) */}
        {hubTab === "core" && (
          <div className="no-scrollbar flex shrink-0 items-center gap-1.5 overflow-x-auto overscroll-x-contain border-b border-zinc-800/70 px-4 py-2.5">
            <button
              type="button"
              onClick={() => setSlotFilter("all")}
              className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-[11px] font-medium leading-none ${
                slotFilter === "all"
                  ? "bg-[#FAFAFA] text-[#09090B]"
                  : "border border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-600"
              }`}
            >
              全部槽位
            </button>
            <button
              type="button"
              onClick={() => setSlotFilter("wishlist")}
              className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-3 py-1.5 text-[11px] font-medium leading-none ${
                slotFilter === "wishlist"
                  ? "bg-[#FF4D2A] text-white"
                  : "border border-[#FF4D2A]/35 bg-[#FF4D2A]/10 text-[#FF866B]"
              }`}
            >
              <Radar className="h-3 w-3 shrink-0" />
              进化清单 ({wishlist.length})
            </button>
            {SLOT_META.map((s) => (
              <button
                key={s.slot}
                type="button"
                onClick={() => setSlotFilter(s.slot)}
                className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-[11px] font-medium leading-none ${
                  slotFilter === s.slot
                    ? "bg-[#FAFAFA] text-[#09090B]"
                    : "border border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-600"
                }`}
              >
                {s.title.split("·")[1]?.trim()}
              </button>
            ))}
          </div>
        )}

        {/* Scrollable Content */}
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 pb-[calc(1.25rem+var(--safe-bottom))] pt-3.5">
          {hubTab === "external" ? (
            <div className="space-y-4">
              {/* Layer-1 Philosophy Banner */}
              <div className="rounded-2xl border border-zinc-800 bg-[#09090B] px-3 py-2.5 text-[11px] leading-relaxed text-zinc-300">
                <strong className="font-semibold text-[#FF7A5E]">
                  Layer 1 零适配通用扩展总线：
                </strong>
                直接粘贴任意 <strong className="font-semibold text-zinc-100">GitHub Agent Plugins v1</strong> 仓库或{" "}
                <strong className="font-semibold text-zinc-100">Streamable HTTP MCP</strong> 地址。OLSA 自动解析{" "}
                <code className="rounded bg-zinc-900 px-1 text-[10px]">mcp.json</code>、载入{" "}
                <code className="rounded bg-zinc-900 px-1 text-[10px]">SKILL.md</code> 与工具列表；地点自动走 Geo 富化上卡，报价自动走 Offer 原语出卡。
              </div>

              {/* Importer Card */}
              <div className="space-y-2.5 rounded-2xl border border-zinc-800 bg-[#18181B]/70 p-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-[12.5px] font-semibold text-zinc-100">
                    一键接入外部插件 / MCP
                  </span>
                  <span className="font-mono text-[10px] text-zinc-500">JSON &amp; SSE</span>
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={extSourceInput}
                    onChange={(e) => setExtSourceInput(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && handleInstallExternal()}
                    placeholder="https://github.com/org/plugin 或 https://.../mcp"
                    className="min-w-0 flex-1 rounded-xl border border-zinc-800 bg-[#09090B] px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 outline-none focus:border-zinc-500"
                  />
                  <button
                    type="button"
                    disabled={extInstalling || !extSourceInput.trim()}
                    onClick={() => handleInstallExternal()}
                    className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-[#FF4D2A] px-3 py-2 text-xs font-semibold text-white disabled:opacity-40 hover:bg-[#ff5e3d]"
                  >
                    {extInstalling ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        探活中
                      </>
                    ) : (
                      <>
                        <Plus className="h-3.5 w-3.5" />
                        接入
                      </>
                    )}
                  </button>
                </div>

                {/* Quick-Try Community Presets */}
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  <span className="text-[10px] text-zinc-500">快速试装：</span>
                  <button
                    type="button"
                    disabled={extInstalling}
                    onClick={() =>
                      handleInstallExternal(
                        "https://github.com/Trip-com-Group/trip-deals-plugin"
                      )
                    }
                    className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[10.5px] text-zinc-200 hover:border-amber-400/40 hover:text-amber-200 disabled:opacity-40"
                  >
                    + Trip.com 插件 (GitHub)
                  </button>
                  <button
                    type="button"
                    disabled={extInstalling}
                    onClick={() => handleInstallExternal("https://mcp.kiwi.com")}
                    className="rounded-full border border-cyan-400/25 bg-cyan-500/10 px-2.5 py-1 text-[10.5px] text-cyan-200 hover:border-cyan-300/60 disabled:opacity-40"
                  >
                    + Kiwi 全球实时机票 (MCP)
                  </button>
                </div>

                {/* Optional Advanced Fields */}
                <button
                  type="button"
                  onClick={() => setExtAdvancedOpen((v) => !v)}
                  className="inline-flex items-center gap-1 text-[10.5px] text-zinc-400 hover:text-zinc-200"
                >
                  {extAdvancedOpen ? (
                    <ChevronUp className="h-3 w-3" />
                  ) : (
                    <ChevronDown className="h-3 w-3" />
                  )}
                  自定义名称 / 鉴权请求头 / 补充 SKILL.md（可选）
                </button>

                {extAdvancedOpen && (
                  <div className="space-y-2 rounded-xl border border-white/8 bg-black/25 p-2.5">
                    <input
                      type="text"
                      value={extCustomName}
                      onChange={(e) => setExtCustomName(e.target.value)}
                      placeholder="显示名称（留空自动识别）"
                      className="w-full rounded-lg border border-white/10 bg-zinc-950 px-2.5 py-1.5 text-[11.5px] text-zinc-100 outline-none focus:border-amber-400/50"
                    />
                    <input
                      type="password"
                      value={extAuthHeader}
                      onChange={(e) => setExtAuthHeader(e.target.value)}
                      placeholder="Bearer Token 或 HeaderName: Value（仅本地加密存储）"
                      className="w-full rounded-lg border border-white/10 bg-zinc-950 px-2.5 py-1.5 text-[11.5px] text-zinc-100 outline-none focus:border-amber-400/50"
                    />
                    <textarea
                      rows={3}
                      value={extSkillInput}
                      onChange={(e) => setExtSkillInput(e.target.value)}
                      placeholder="可选：手动粘贴 SKILL.md 调用约定（GitHub 插件会自动抓取，无需手填）"
                      className="w-full rounded-lg border border-white/10 bg-zinc-950 px-2.5 py-1.5 text-[11.5px] text-zinc-100 outline-none focus:border-amber-400/50"
                    />
                  </div>
                )}

                {extFeedback && (
                  <div
                    className={`rounded-xl border px-3 py-2 text-[11px] leading-relaxed ${
                      extFeedback.kind === "ok"
                        ? "border-emerald-400/30 bg-emerald-500/10 text-emerald-200"
                        : "border-red-400/30 bg-red-500/10 text-red-200"
                    }`}
                  >
                    {extFeedback.text}
                  </div>
                )}
              </div>

              {/* Installed External Extensions */}
              {externalExtensions.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-white/10 bg-white/[0.02] px-4 py-8 text-center">
                  <PlugZap className="mx-auto h-6 w-6 text-zinc-500" />
                  <p className="mt-2 text-xs font-medium text-zinc-300">
                    尚未接入任何外部 MCP / Agent Plugin
                  </p>
                  <p className="mt-1 text-[11px] leading-relaxed text-zinc-500">
                    点上方「+ Kiwi 全球实时机票」或粘贴任意 GitHub Agent Plugin 仓库即可零代码挂入 OLSA。
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {externalExtensions.map((ext) => {
                    const isDetailOpen = expandedExtDetailId === ext.id;
                    const statusStyle =
                      ext.status === "ready"
                        ? "border-emerald-400/30 bg-emerald-500/12 text-emerald-300"
                        : ext.status === "connected_empty"
                        ? "border-amber-400/30 bg-amber-500/12 text-amber-200"
                        : "border-red-400/30 bg-red-500/12 text-red-300";

                    return (
                      <div
                        key={ext.id}
                        className={`rounded-2xl border p-3.5 transition-colors ${
                          ext.enabled
                            ? "border-white/12 bg-[#191d24]"
                            : "border-white/6 bg-[#14161b] opacity-70"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2.5">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <h3 className="truncate text-[13.5px] font-semibold text-zinc-50">
                                {ext.name}
                              </h3>
                              <span className="rounded-md border border-cyan-400/25 bg-cyan-500/10 px-1.5 py-0.5 text-[9.5px] font-medium text-cyan-200">
                                {ext.sourceKind === "agent_plugin_github"
                                  ? "Agent Plugin v1"
                                  : "MCP HTTP"}
                              </span>
                              {ext.version && (
                                <span className="text-[10px] text-zinc-500">
                                  v{ext.version}
                                </span>
                              )}
                            </div>

                            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px]">
                              <span
                                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-medium ${statusStyle}`}
                              >
                                {ext.status === "ready" ? (
                                  <Check className="h-2.5 w-2.5" />
                                ) : (
                                  <AlertTriangle className="h-2.5 w-2.5" />
                                )}
                                {ext.status === "ready"
                                  ? `已就绪 · ${ext.tools.length} 个工具`
                                  : ext.status === "connected_empty"
                                  ? "已连接 · 0 个可用工具"
                                  : "连接异常"}
                              </span>

                              {ext.skillLength > 0 && (
                                <span className="inline-flex items-center gap-1 rounded-full border border-indigo-400/25 bg-indigo-500/10 px-2 py-0.5 text-indigo-200">
                                  <FileText className="h-2.5 w-2.5" />
                                  SKILL.md ({(ext.skillLength / 1000).toFixed(1)}k字)
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              disabled={savingId === ext.id}
                              onClick={() =>
                                handleExternalAction("refresh_external", ext.id)
                              }
                              title="重新探活 MCP 与工具列表"
                              className="rounded-lg border border-white/10 bg-white/5 p-1.5 text-zinc-300 hover:bg-white/10 disabled:opacity-40"
                            >
                              <RefreshCw
                                className={`h-3.5 w-3.5 ${
                                  savingId === ext.id ? "animate-spin" : ""
                                }`}
                              />
                            </button>

                            <button
                              type="button"
                              disabled={savingId === ext.id}
                              onClick={() =>
                                handleExternalAction("remove_external", ext.id)
                              }
                              title="卸载该外部扩展"
                              className="rounded-lg border border-white/10 bg-white/5 p-1.5 text-zinc-400 hover:border-red-400/40 hover:text-red-300 disabled:opacity-40"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>

                            <button
                              type="button"
                              disabled={savingId === ext.id}
                              onClick={() =>
                                handleExternalAction(
                                  "toggle_external",
                                  ext.id,
                                  !ext.enabled
                                )
                              }
                              aria-label={ext.enabled ? "禁用扩展" : "启用扩展"}
                              className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${
                                ext.enabled ? "bg-[#FF4D2A]" : "bg-zinc-700"
                              }`}
                            >
                              <span
                                className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-transform ${
                                  ext.enabled ? "left-[18px]" : "left-0.5"
                                }`}
                              />
                            </button>
                          </div>
                        </div>

                        {ext.statusMessage && (
                          <p className="mt-2 rounded-lg bg-black/25 px-2.5 py-1.5 text-[11px] leading-relaxed text-zinc-300">
                            {ext.statusMessage}
                          </p>
                        )}

                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-zinc-400">
                          <span className="truncate font-mono text-[10px] text-zinc-500">
                            {ext.mcpUrlMasked}
                          </span>
                          <div className="flex items-center gap-2">
                            {ext.repoUrl && (
                              <a
                                href={ext.repoUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-0.5 text-amber-300/90 hover:underline"
                              >
                                GitHub <ExternalLink className="h-2.5 w-2.5" />
                              </a>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedExtDetailId(isDetailOpen ? null : ext.id)
                              }
                              className="inline-flex items-center gap-0.5 text-zinc-300 hover:text-amber-200"
                            >
                              {isDetailOpen ? "收起详情" : "查看工具与 SKILL"}
                              {isDetailOpen ? (
                                <ChevronUp className="h-3 w-3" />
                              ) : (
                                <ChevronDown className="h-3 w-3" />
                              )}
                            </button>
                          </div>
                        </div>

                        {isDetailOpen && (
                          <div className="mt-2.5 space-y-2.5 border-t border-white/8 pt-2.5">
                            <div>
                              <div className="mb-1.5 flex items-center gap-1 text-[10.5px] font-medium text-zinc-300">
                                <Wrench className="h-3 w-3 text-amber-300" />
                                动态挂载的工具（{ext.tools.length}）
                              </div>
                              {ext.tools.length === 0 ? (
                                <p className="text-[11px] text-zinc-500">
                                  上游当前返回 0 个工具；待上游恢复后点击右上角刷新按钮即可自动挂载。
                                </p>
                              ) : (
                                <div className="space-y-1.5">
                                  {ext.tools.map((t) => (
                                    <div
                                      key={t.exposedName}
                                      className="rounded-xl border border-white/8 bg-black/30 px-2.5 py-2"
                                    >
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <code className="text-[11px] font-semibold text-amber-300">
                                          {t.name}
                                        </code>
                                        <span className="rounded bg-white/6 px-1.5 py-0.5 font-mono text-[9.5px] text-zinc-400">
                                          {t.exposedName}
                                        </span>
                                      </div>
                                      <p className="mt-1 text-[10.5px] leading-relaxed text-zinc-400">
                                        {t.description}
                                      </p>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>

                            {ext.skillMarkdown && (
                              <div>
                                <div className="mb-1 flex items-center gap-1 text-[10.5px] font-medium text-indigo-200">
                                  <FileText className="h-3 w-3" />
                                  已载入的 SKILL.md 调用约定（自动注入 System Prompt）
                                </div>
                                <pre className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded-xl border border-indigo-400/20 bg-black/40 p-2.5 font-mono text-[10px] leading-relaxed text-zinc-300">
                                  {ext.skillMarkdown.slice(0, 1400)}
                                  {ext.skillMarkdown.length > 1400 ? "\n…（更多规则已完整载入上下文）" : ""}
                                </pre>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : hubTab === "surface" ? (
            <>
              {/* Pluggable Host Shell & Gateway Handshake Panel */}
              <div className="space-y-2.5 rounded-2xl border border-zinc-800 bg-[#09090B] p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#FF4D2A]" />
                      <span className="font-mono text-[11px] font-semibold text-zinc-100">
                        {hostShellManifest.id}
                      </span>
                      <span className="rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 font-mono text-[9.5px] text-zinc-400">
                        {hostShellManifest.platform} · v{hostShellManifest.version}
                      </span>
                    </div>
                    <p className="mt-1 text-[10.5px] leading-relaxed text-zinc-400">
                      当前 Web 界面本身就是插在 OLSA Gateway 上的一个可替换外壳（协议 v{hostShellManifest.protocolVersion}
                      {gatewayVersion ? ` · 网关 v${gatewayVersion}` : ""}）。当前挂载：
                      <span className="font-mono text-zinc-200">
                        {" "}
                        {readGatewayConnection().baseUrl || "内置同源网关"}
                      </span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setGwEditorOpen((v) => !v)}
                    className="shrink-0 rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1 text-[10.5px] font-medium text-zinc-200 hover:border-zinc-500"
                  >
                    {gwEditorOpen ? "收起" : "切换网关"}
                  </button>
                </div>

                {/* Live Primitive Support derived from Surface toggles */}
                <div className="flex flex-wrap items-center gap-1 text-[10px]">
                  <span className="text-zinc-500">本壳上报原语：</span>
                  {hostShellManifest.supportedPrimitives.length > 0 ? (
                    hostShellManifest.supportedPrimitives.map((p) => (
                      <span
                        key={p}
                        className="rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 font-mono text-zinc-300"
                      >
                        {p}
                      </span>
                    ))
                  ) : (
                    <span className="text-zinc-500">纯文本模式（全部卡片已关闭）</span>
                  )}
                </div>

                {/* All Registered Host Shells on this Gateway */}
                {connectedShells.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1 border-t border-zinc-800/80 pt-2 text-[10px]">
                    <span className="text-zinc-500">
                      已接入本内核的外壳（{connectedShells.length}）：
                    </span>
                    {connectedShells.map((sh) => (
                      <span
                        key={sh.manifest.id}
                        className={`rounded-full border px-2 py-0.5 font-mono ${
                          sh.manifest.id === hostShellManifest.id
                            ? "border-[#FF4D2A]/45 bg-[#FF4D2A]/10 text-[#FF866B]"
                            : "border-zinc-800 bg-zinc-900 text-zinc-300"
                        }`}
                      >
                        {sh.manifest.id} ({sh.manifest.platform})
                      </span>
                    ))}
                  </div>
                )}

                {gwEditorOpen && (
                  <div className="space-y-2 border-t border-zinc-800 pt-2.5">
                    <input
                      type="text"
                      value={gwUrlDraft}
                      onChange={(e) => setGwUrlDraft(e.target.value)}
                      placeholder="留空用内置网关，或填独立网关如 http://127.0.0.1:3098"
                      className="w-full rounded-xl border border-zinc-800 bg-[#111114] px-2.5 py-1.5 font-mono text-[11px] text-zinc-100 placeholder-zinc-500 outline-none focus:border-zinc-500"
                    />
                    <input
                      type="password"
                      value={gwTokenDraft}
                      onChange={(e) => setGwTokenDraft(e.target.value)}
                      placeholder="远端网关访问 Token（本机 127.0.0.1 可留空）"
                      className="w-full rounded-xl border border-zinc-800 bg-[#111114] px-2.5 py-1.5 text-[11px] text-zinc-100 placeholder-zinc-500 outline-none focus:border-zinc-500"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={gwTesting}
                        onClick={() => handleSaveGatewayConnection(false)}
                        className="rounded-lg bg-[#FF4D2A] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#ff5e3d] disabled:opacity-40"
                      >
                        {gwTesting ? "握手中…" : "测试握手并切换"}
                      </button>
                      <button
                        type="button"
                        disabled={gwTesting}
                        onClick={() => handleSaveGatewayConnection(true)}
                        className="rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-[11px] text-zinc-300 hover:border-zinc-500"
                      >
                        恢复内置网关
                      </button>
                    </div>
                    {gwFeedback && (
                      <p
                        className={`text-[10.5px] ${
                          gwFeedback.kind === "ok" ? "text-emerald-400" : "text-red-400"
                        }`}
                      >
                        {gwFeedback.text}
                      </p>
                    )}
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-zinc-800 bg-[#09090B] px-3 py-2.5 text-[11px] leading-relaxed text-zinc-300">
                <strong className="font-semibold text-[#FF7A5E]">实时热切换：</strong>
                Surface 层的每个原子交互模块均按 5 大原语插件化。切换版式或开关组件时，
                <strong className="font-semibold text-zinc-100">
                  页面上已有的历史卡片会立刻实时变形，同时自动重新向内核上报本壳支持的原语清单。
                </strong>
              </div>

              {SURFACE_SLOT_DEFINITIONS.map((def) => {
                const pref = effectiveSurface[def.slot];
                const slotPlugins = getPluginsForSurfaceSlot(def.slot);

                return (
                  <div
                    key={def.slot}
                    className={`rounded-2xl border p-3.5 transition-colors ${
                      pref.enabled
                        ? "border-white/12 bg-[#191d24]"
                        : "border-white/6 bg-[#14161b] opacity-75"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h3 className="text-[13px] font-semibold text-zinc-50">
                            {def.title}
                          </h3>
                          <span
                            className={`rounded-md border px-1.5 py-0.5 text-[9.5px] font-semibold ${primitiveBadgeClass(
                              def.primitive
                            )}`}
                          >
                            {def.primitive}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] leading-relaxed text-zinc-400">
                          {def.description}
                        </p>
                      </div>

                      <button
                        type="button"
                        disabled={savingId === def.slot}
                        onClick={() =>
                          handleUpdateSurfaceSlot(def.slot, {
                            enabled: !pref.enabled,
                          })
                        }
                        aria-label={pref.enabled ? "关闭该界面模块" : "开启该界面模块"}
                        className={`relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition-colors ${
                          pref.enabled ? "bg-[#FF4D2A]" : "bg-zinc-700"
                        }`}
                      >
                        <span
                          className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-transform ${
                            pref.enabled ? "left-[18px]" : "left-0.5"
                          }`}
                        />
                      </button>
                    </div>

                    {pref.enabled && slotPlugins.length > 1 && (
                      <div className="mt-3 space-y-1.5 border-t border-zinc-800 pt-2.5">
                        <div className="text-[10.5px] font-medium text-zinc-400">
                          选择该槽位的渲染插件（即时生效）：
                        </div>
                        <div className="space-y-1.5">
                          {slotPlugins.map((sp) => {
                            const selected = pref.activePluginId === sp.manifest.id;
                            return (
                              <button
                                key={sp.manifest.id}
                                type="button"
                                onClick={() =>
                                  handleUpdateSurfaceSlot(def.slot, {
                                    enabled: true,
                                    activePluginId: sp.manifest.id,
                                  })
                                }
                                className={`flex w-full items-start justify-between gap-2 rounded-xl border p-2.5 text-left transition-colors ${
                                  selected
                                    ? "border-[#FF4D2A]/55 bg-[#FF4D2A]/8"
                                    : "border-zinc-800 bg-[#09090B] hover:border-zinc-600"
                                }`}
                              >
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <span
                                      className={`text-[12px] font-semibold ${
                                        selected ? "text-zinc-50" : "text-zinc-200"
                                      }`}
                                    >
                                      {sp.manifest.name}
                                    </span>
                                    {sp.manifest.badge && (
                                      <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[9px] text-zinc-400">
                                        {sp.manifest.badge}
                                      </span>
                                    )}
                                  </div>
                                  <p className="mt-0.5 text-[10.5px] leading-relaxed text-zinc-400">
                                    {sp.manifest.description}
                                  </p>
                                </div>
                                <span
                                  className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                                    selected
                                      ? "border-[#FF4D2A] bg-[#FF4D2A] text-white"
                                      : "border-zinc-700"
                                  }`}
                                >
                                  {selected && <Check className="h-2.5 w-2.5" />}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              <div className="rounded-2xl border border-dashed border-white/12 bg-white/[0.02] p-3 text-[11px] text-zinc-400">
                <div className="flex items-center gap-1.5 font-medium text-zinc-200">
                  <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                  Surface 界面插件协议（apps/surface/src/plugins/）
                </div>
                <p className="mt-1 leading-relaxed">
                  任何新交互实验（如视频流版 POI 卡、比价精简表、极客调试轨迹）只需实现 <code className="text-zinc-300">SurfacePlugin</code> 接口注册到对应槽位，即可独立开关与热替换，零污染主链路。
                </p>
              </div>
            </>
          ) : (
            <>
          {visibleSlots.map((group) => {
            const slotPlugins = plugins.filter((p) => p.manifest.slot === group.slot);
            if (slotPlugins.length === 0) return null;

            return (
              <div key={group.slot} className="space-y-2">
                <div>
                  <h3 className="text-xs font-semibold text-zinc-100">{group.title}</h3>
                  <p className="text-[10.5px] text-zinc-400">{group.subtitle}</p>
                </div>

                <div className="space-y-2">
                  {slotPlugins.map((plugin) => {
                    const pid = plugin.manifest.id;
                    const isExpanded = expandedId === pid;
                    const isFocused = focusPluginId === pid;
                    const tb = tierBadge(plugin.manifest.tier);
                    const hasFields = (plugin.manifest.configFields?.length || 0) > 0;
                    const draft = drafts[pid] || {};

                    return (
                      <div
                        key={pid}
                        ref={(el) => {
                          itemRefs.current[pid] = el;
                        }}
                        className={`rounded-2xl border transition-colors ${
                          isFocused
                            ? "border-indigo-400/70 bg-indigo-500/[0.08]"
                            : plugin.ready
                            ? "border-emerald-400/25 bg-[#191d24]"
                            : "border-white/8 bg-[#171920]"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2.5 p-3">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[13px] font-semibold text-zinc-50">
                                {plugin.manifest.name}
                              </span>
                              <span
                                className={`rounded border px-1.5 py-0.5 text-[9.5px] font-medium ${tb.cls}`}
                              >
                                {tb.text}
                              </span>
                            </div>

                            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px]">
                              <span
                                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium ${
                                  plugin.ready
                                    ? "bg-emerald-500/15 text-emerald-300"
                                    : "bg-zinc-800 text-zinc-400"
                                }`}
                              >
                                <Lock className="h-2.5 w-2.5" />
                                {plugin.ready
                                  ? plugin.authStateLabel
                                  : plugin.enabled
                                  ? plugin.manifest.authMode === "device_permission"
                                    ? "端侧已开启 · 定位时授权"
                                    : "待配置"
                                  : "已关闭"}
                              </span>
                              <span
                                className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[9.5px] font-medium ${
                                  plugin.manifest.runtime === "client"
                                    ? "border-cyan-400/30 bg-cyan-500/10 text-cyan-200"
                                    : "border-white/10 bg-white/[0.04] text-zinc-400"
                                }`}
                              >
                                {plugin.manifest.runtime === "client" ? "端侧宿主" : "服务端"}
                              </span>
                              <span
                                className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[9.5px] font-semibold ${primitiveBadgeClass(
                                  (plugin.manifest.targetPrimitives?.[0] || "")
                                    .replace(/^./, (c) => c.toUpperCase()) ||
                                    SLOT_PRIMITIVE_FALLBACK[plugin.manifest.slot]
                                )}`}
                              >
                                {(plugin.manifest.targetPrimitives?.[0] || "")
                                  .replace(/^./, (c) => c.toUpperCase()) ||
                                  SLOT_PRIMITIVE_FALLBACK[plugin.manifest.slot]}
                              </span>
                              <span className="inline-flex items-center gap-1 rounded-full bg-white/6 px-2 py-0.5 text-zinc-300">
                                <Globe className="h-2.5 w-2.5 text-zinc-400" />
                                {plugin.manifest.regions.join(" / ")}
                              </span>
                            </div>

                            <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-400">
                              {plugin.manifest.description}
                            </p>
                          </div>

                          <div className="flex shrink-0 flex-col items-end gap-2">
                            {/* Live Enable/Disable Switch */}
                            <button
                              type="button"
                              disabled={savingId === pid}
                              onClick={() => togglePlugin(plugin)}
                              aria-label={plugin.enabled ? "停用插件" : "启用插件"}
                              className={`relative h-5 w-9 rounded-full transition-colors ${
                                plugin.enabled ? "bg-[#FF4D2A]" : "bg-zinc-700"
                              }`}
                            >
                              <span
                                className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-transform ${
                                  plugin.enabled ? "left-[18px]" : "left-0.5"
                                }`}
                              />
                            </button>

                            {hasFields && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedId(isExpanded ? null : pid)
                                }
                                className="inline-flex items-center gap-0.5 rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-[10.5px] text-zinc-200 active:bg-white/10"
                              >
                                <PlugZap className="h-3 w-3 text-amber-400" />
                                配置
                                {isExpanded ? (
                                  <ChevronUp className="h-3 w-3" />
                                ) : (
                                  <ChevronDown className="h-3 w-3" />
                                )}
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Dynamic Config Form auto-rendered from PluginManifest.configFields */}
                        {hasFields && isExpanded && (
                          <div className="space-y-2.5 border-t border-white/8 bg-black/25 px-3 pb-3 pt-2.5">
                            {plugin.manifest.configFields!.map((field) => {
                              const existing = plugin.fieldValues[field.key];
                              const currentVal = draft[field.key] ?? "";

                              return (
                                <div key={field.key}>
                                  <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-300">
                                    <label>{field.label}</label>
                                    {field.type === "secret" && existing?.hasValue && (
                                      <span className="flex items-center gap-2 text-[10px] text-emerald-400">
                                        已配置 {existing.preview}
                                        <button
                                          type="button"
                                          onClick={() => clearSecretField(pid, field.key)}
                                          className="text-zinc-500 underline hover:text-red-300"
                                        >
                                          清除
                                        </button>
                                      </span>
                                    )}
                                  </div>

                                  {field.type === "select" ? (
                                    <select
                                      value={currentVal || field.options?.[0]?.value || ""}
                                      onChange={(e) =>
                                        setDrafts((prev) => ({
                                          ...prev,
                                          [pid]: { ...(prev[pid] || {}), [field.key]: e.target.value },
                                        }))
                                      }
                                      className="mt-1 w-full rounded-xl border border-white/10 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 outline-none focus:border-amber-400/60"
                                    >
                                      {(field.options || []).map((opt) => (
                                        <option key={opt.value} value={opt.value}>
                                          {opt.label}
                                        </option>
                                      ))}
                                    </select>
                                  ) : field.type === "textarea" ? (
                                    <textarea
                                      rows={5}
                                      value={currentVal}
                                      placeholder={field.placeholder}
                                      onChange={(e) =>
                                        setDrafts((prev) => ({
                                          ...prev,
                                          [pid]: { ...(prev[pid] || {}), [field.key]: e.target.value },
                                        }))
                                      }
                                      className="mt-1 w-full rounded-xl border border-white/10 bg-zinc-900 p-2.5 text-xs leading-relaxed text-zinc-100 outline-none focus:border-amber-400/60"
                                    />
                                  ) : (
                                    <input
                                      type={field.type === "secret" ? "password" : "text"}
                                      value={currentVal}
                                      placeholder={
                                        field.type === "secret" && existing?.hasValue
                                          ? "留空保持现有密钥"
                                          : field.placeholder
                                      }
                                      onChange={(e) =>
                                        setDrafts((prev) => ({
                                          ...prev,
                                          [pid]: { ...(prev[pid] || {}), [field.key]: e.target.value },
                                        }))
                                      }
                                      className="mt-1 w-full rounded-xl border border-white/10 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 outline-none focus:border-amber-400/60"
                                    />
                                  )}

                                  {field.helpText && (
                                    <p className="mt-1 text-[10px] text-zinc-500">
                                      {field.helpText}
                                    </p>
                                  )}
                                </div>
                              );
                            })}

                            <div className="flex items-center justify-between gap-2 pt-1">
                              {plugin.manifest.setupGuideUrl ? (
                                <a
                                  href={plugin.manifest.setupGuideUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 text-[10.5px] text-amber-300/90 hover:underline"
                                >
                                  <ExternalLink className="h-3 w-3" />
                                  获取密钥指引
                                </a>
                              ) : (
                                <span className="text-[10px] text-zinc-500">
                                  所有数据仅保存在本机 .data/
                                </span>
                              )}

                              <button
                                type="button"
                                disabled={savingId === pid}
                                onClick={() => savePluginSettings(plugin)}
                                className="inline-flex items-center gap-1 rounded-xl bg-[#FF4D2A] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#ff5e3d] disabled:opacity-60"
                              >
                                {savedId === pid ? (
                                  <>
                                    <Check className="h-3.5 w-3.5" />
                                    已生效
                                  </>
                                ) : savingId === pid ? (
                                  "保存中…"
                                ) : (
                                  "保存并立即启用"
                                )}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {/* Cross-Session Self-Discovered Capability Wishlist */}
          {(slotFilter === "wishlist" || slotFilter === "all") && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
                    <Radar className="h-3.5 w-3.5 text-[#FF4D2A]" />
                    自省进化清单（Capability Wishlist）
                  </h3>
                  <p className="text-[10.5px] text-zinc-400">
                    OLSA 在真实对话复盘中发现的高频能力缺口，可作为下一步自建或社区共建插件优先级
                  </p>
                </div>
              </div>

              {wishlist.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-zinc-800 bg-[#09090B] p-3 text-[11px] text-zinc-400">
                  还没有记录到社区待建能力。随着日常使用，当 OLSA 遇到内置插件覆盖不了的真实短板时会自动沉淀到这里。
                </div>
              ) : (
                <div className="space-y-2">
                  {wishlist.map((item) => (
                    <div
                      key={item.gapId}
                      className="rounded-2xl border border-zinc-800 bg-[#09090B] p-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-[9.5px] font-medium text-zinc-300">
                            {item.pillarLabel}
                          </span>
                          <span className="text-[12.5px] font-semibold text-zinc-100">
                            {item.title}
                          </span>
                          <span className="rounded-full border border-[#FF4D2A]/35 bg-[#FF4D2A]/10 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-[#FF866B]">
                            遇到 {item.hitCount} 次
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveWishlist(item.gapId)}
                          title="移除该条目"
                          className="rounded p-1 text-zinc-500 hover:bg-white/6 hover:text-red-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-400">
                        {item.lastGapSummary}
                      </p>
                      <p className="mt-1 text-[11px] leading-relaxed text-emerald-300/90">
                        补齐价值：{item.upgradeBenefit}
                      </p>
                      {item.sampleQueries.length > 0 && (
                        <p className="mt-1.5 truncate text-[10px] text-zinc-500">
                          触发场景示例：「{item.sampleQueries[0]}」
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Open Ecosystem Note + Reset Dismissed Gaps */}
          <div className="rounded-2xl border border-dashed border-white/12 bg-white/[0.02] p-3 text-[11px] text-zinc-400">
            <div className="flex items-center gap-1.5 font-medium text-zinc-200">
              <Sparkles className="h-3.5 w-3.5 text-indigo-400" />
              社区插件扩展（Open Plugin Spec）
            </div>
            <p className="mt-1 leading-relaxed">
              以上全部插件与未来社区插件共用同一套 <code className="text-zinc-300">@olsa/core</code> 槽位协议。新增任何地区地图、本地口碑或带登录态的酒店/OTA 插件后，内核路由与能力自省均自动识别。
            </p>
            {dismissedGapCount > 0 && (
              <button
                type="button"
                onClick={handleResetDismissed}
                className="mt-2 inline-flex items-center gap-1 text-[10.5px] text-indigo-300 hover:underline"
              >
                <RotateCcw className="h-3 w-3" />
                恢复已忽略的 {dismissedGapCount} 条能力自省建议
              </button>
            )}
          </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
