"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUp,
  Blocks,
  BrainCircuit,
  Compass,
  LayoutGrid,
  LocateFixed,
  MapPin,
  QrCode,
  RotateCcw,
  Search,
  Settings,
  Sparkles,
  X,
} from "lucide-react";
import type {
  CapabilityWishlistEntry,
  ChatMessage,
  ExternalExtensionStatusView,
  GatewayHandshakeResponse,
  LocationAnchor,
  MaskedLLMConfig,
  OlsaCard,
  PluginStatusView,
  RegisteredShellRecord,
  SessionState,
  StreamEvent,
  SurfaceSlotPreference,
} from "@olsa/core";
import type {
  LocationAnchorPluginProps,
  SessionLedgerPluginProps,
} from "@/plugins/core-surface-plugins";
import { resolveSurfacePlugin } from "@/plugins/registry";
import { gatewayFetch, performShellHandshake } from "@/shell/gateway-client";
import { buildWebHostShellManifest } from "@/shell/manifest";
import MessageStream from "./MessageStream";
import CapabilitiesHubDrawer from "./drawers/CapabilitiesHubDrawer";
import MemoryDrawer from "./drawers/MemoryDrawer";
import ModelSettingsDrawer from "./drawers/ModelSettingsDrawer";
import QrShareDrawer from "./drawers/QrShareDrawer";

function uid(): string {
  return `m_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function normalizeHotelMatchKey(name: string): { cjk: string; latin: string[] } {
  const cleaned = name
    .toLowerCase()
    .replace(
      /(上海|北京|东京|大阪|京都|香港|澳门|台北|深圳|广州|杭州|成都|新加坡|曼谷|首尔|伦敦|纽约|巴黎|shanghai|beijing|tokyo|osaka|kyoto|hong kong|singapore|bangkok|seoul|london|new york|paris)/gi,
      " "
    )
    .replace(
      /(大酒店|酒店|宾馆|饭店|度假村|中心|步行街|国际|精品|店|\bhotels?\b|\bresorts?\b|\bsuites?\b|\binn\b|\bthe\b|\band\b|\bby\b)/gi,
      " "
    );
  const cjk = (cleaned.match(/[\u4e00-\u9fa5]+/g) || []).join("");
  const latin = (cleaned.match(/[a-z0-9]+/g) || []).filter((t) => t.length >= 4);
  return { cjk, latin };
}

function isSameHotelCardName(a: string, b: string): boolean {
  const ka = normalizeHotelMatchKey(a);
  const kb = normalizeHotelMatchKey(b);
  for (const tok of ka.latin) {
    if (kb.latin.includes(tok) || kb.latin.join(" ").includes(tok)) return true;
  }
  if (ka.cjk.length >= 2 && kb.cjk.length >= 2) {
    for (let i = 0; i <= ka.cjk.length - 2; i++) {
      if (kb.cjk.includes(ka.cjk.slice(i, i + 2))) return true;
    }
  }
  return false;
}

function upsertMessageCard(existing: OlsaCard[], incoming: OlsaCard): OlsaCard[] {
  if (incoming.cardType === "poi_deck") {
    return [...existing.filter((c) => c.cardType !== "poi_deck"), incoming];
  }
  if (incoming.cardType === "offer_deck") {
    return [...existing.filter((c) => c.cardType !== "offer_deck"), incoming];
  }
  if (incoming.cardType === "spatial_itinerary") {
    return [...existing.filter((c) => c.cardType !== "spatial_itinerary"), incoming];
  }
  if (incoming.cardType === "capability_upgrade") {
    return [...existing.filter((c) => c.cardType !== "capability_upgrade"), incoming];
  }
  if (incoming.cardType === "hotel_acc") {
    const filtered = existing.filter((prev) => {
      if (prev.cardType !== "hotel_acc") return true;
      if (incoming.replacePrevious) return false;
      if (prev.priceMode === "deep_link_verify" && incoming.priceMode !== "deep_link_verify") {
        return false;
      }
      if (isSameHotelCardName(prev.hotel.name, incoming.hotel.name)) return false;
      return true;
    });
    return [...filtered, incoming];
  }
  return [...existing, incoming];
}

const STARTER_PROMPTS = [
  {
    tag: "同城探店 + 能力自省",
    text: "上海静安寺附近找 3 家安静、适合两人聊天的自然酒小馆或 Bistro，别推网红排队店",
  },
  {
    tag: "多轮深度筛酒店",
    text: "带两个孩子（7岁和10岁）去芝加哥住市中心，想晚饭后还能在室内泳池游泳，怎么选？",
  },
  {
    tag: "四层实时比价",
    text: "帮我比价上海素凯泰酒店下周末住一晚的含税总价，区分可免费取消和最低价",
  },
  {
    tag: "防折返行程",
    text: "帮我排一份旧金山经典一日游，早上从渔人码头出发，想顺路去艺术宫和唐人街吃午饭",
  },
];

export default function SurfaceShell() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);

  const [llmConfigured, setLlmConfigured] = useState(false);
  const [llmModel, setLlmModel] = useState("");
  const [plugins, setPlugins] = useState<PluginStatusView[]>([]);
  const [externalExtensions, setExternalExtensions] = useState<
    ExternalExtensionStatusView[]
  >([]);
  const [surfacePrefs, setSurfacePrefs] = useState<Record<string, SurfaceSlotPreference>>({});
  const [connectedShells, setConnectedShells] = useState<RegisteredShellRecord[]>([]);
  const [handshakeInfo, setHandshakeInfo] = useState<GatewayHandshakeResponse | null>(null);
  const [wishlist, setWishlist] = useState<CapabilityWishlistEntry[]>([]);
  const [dismissedGapIds, setDismissedGapIds] = useState<string[]>([]);
  const [reflectingMessageId, setReflectingMessageId] = useState<string | null>(null);

  const [sessionState, setSessionState] = useState<SessionState | null>(null);

  const [anchor, setAnchor] = useState<LocationAnchor | null>(null);
  const [locationEditorOpen, setLocationEditorOpen] = useState(false);
  const [manualLocationInput, setManualLocationInput] = useState("");
  const [locating, setLocating] = useState(false);
  const [locationNote, setLocationNote] = useState<string | null>(null);

  const [hubOpen, setHubOpen] = useState(false);
  const [hubInitialTab, setHubInitialTab] = useState<"core" | "external" | "surface">("core");
  const [hubFocusPluginId, setHubFocusPluginId] = useState<string | null>(null);
  const [hubFocusWishlist, setHubFocusWishlist] = useState(false);
  const [modelSettingsOpen, setModelSettingsOpen] = useState(false);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);

  const bottomRef = useRef<HTMLDivElement | null>(null);

  const webShellManifest = useMemo(
    () => buildWebHostShellManifest(surfacePrefs),
    [surfacePrefs]
  );

  const refreshSystemState = useCallback(async () => {
    try {
      const [hRes, pRes] = await Promise.all([
        gatewayFetch("health"),
        gatewayFetch("plugins"),
      ]);
      if (hRes.ok) {
        const h = (await hRes.json()) as {
          llmConfigured?: boolean;
          llmModel?: string;
        };
        setLlmConfigured(Boolean(h.llmConfigured));
        setLlmModel(h.llmModel || "");
      }
      let loadedSurface: Record<string, SurfaceSlotPreference> | undefined;
      if (pRes.ok) {
        const p = (await pRes.json()) as {
          plugins?: PluginStatusView[];
          externalExtensions?: ExternalExtensionStatusView[];
          surface?: Record<string, SurfaceSlotPreference>;
          dismissedGapIds?: string[];
          wishlist?: CapabilityWishlistEntry[];
          connectedShells?: RegisteredShellRecord[];
        };
        if (p.plugins) setPlugins(p.plugins);
        if (p.externalExtensions) setExternalExtensions(p.externalExtensions);
        if (p.surface) {
          loadedSurface = p.surface;
          setSurfacePrefs(p.surface);
        }
        if (p.dismissedGapIds) setDismissedGapIds(p.dismissedGapIds);
        if (p.wishlist) setWishlist(p.wishlist);
        if (p.connectedShells) setConnectedShells(p.connectedShells);
      }
      // Perform Host Shell protocol handshake with OLSA Gateway
      try {
        const hs = await performShellHandshake(
          buildWebHostShellManifest(loadedSurface)
        );
        setHandshakeInfo(hs);
        setConnectedShells(hs.connectedShells || []);
      } catch {
        // non-fatal if gateway is unreachable
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const token = params.get("token");

    const init = async () => {
      if (token) {
        await gatewayFetch("auth", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token }),
        }).catch(() => {});
        window.history.replaceState({}, "", window.location.pathname);
      }
      await refreshSystemState();
    };
    init();
  }, [refreshSystemState]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const activePluginsCount = useMemo(
    () => plugins.filter((p) => p.ready).length,
    [plugins]
  );

  const activeSlotRibbon = useMemo(() => {
    const pickTop = (slot: string) => {
      const ready = plugins.filter((p) => p.manifest.slot === slot && p.ready);
      const enhanced = ready.find((p) => p.manifest.tier !== "fallback");
      return enhanced || ready[0];
    };
    return [
      { label: "Geo", p: pickTop("geo") },
      { label: "口碑", p: pickTop("reviews") },
      { label: "酒店", p: pickTop("commerce.hotel") },
      {
        label: "私域",
        p: plugins.find(
          (p) => p.manifest.id === "olsa.context.social-import" && p.ready
        ) || pickTop("context"),
      },
    ];
  }, [plugins]);

  const applyStreamEvent = (assistantId: string, evt: StreamEvent) => {
    if (evt.type === "session_state") {
      setSessionState(evt.state);
      return;
    }
    if (evt.type === "reflection_start") {
      setReflectingMessageId(assistantId);
      return;
    }
    if (evt.type === "capability_upgrade") {
      setReflectingMessageId(null);
      if (evt.card.suggestions.some((s) => s.installKind === "community_roadmap")) {
        refreshSystemState();
      }
    }

    setMessages((prev) =>
      prev.map((m) => {
        if (m.id !== assistantId) return m;
        if (evt.type === "tool_start") {
          return {
            ...m,
            tools: [
              ...(m.tools || []),
              {
                id: evt.id,
                name: evt.name,
                label: evt.label,
                pluginId: evt.pluginId,
                status: "running",
              },
            ],
          };
        }
        if (evt.type === "tool_end") {
          return {
            ...m,
            tools: (m.tools || []).map((t) =>
              t.id === evt.id ? { ...t, status: evt.status, detail: evt.detail } : t
            ),
          };
        }
        if (evt.type === "reset_prose") {
          const note = (evt.note || m.content).trim();
          return {
            ...m,
            thinkingNotes: note ? [...(m.thinkingNotes || []), note] : m.thinkingNotes,
            content: "",
          };
        }
        if (evt.type === "card" || evt.type === "capability_upgrade") {
          return {
            ...m,
            cards: upsertMessageCard(m.cards || [], evt.card),
          };
        }
        if (evt.type === "text_delta") {
          return {
            ...m,
            content: m.content + evt.text,
          };
        }
        if (evt.type === "error") {
          return {
            ...m,
            content: m.content ? `${m.content}\n\n⚠️ ${evt.message}` : `⚠️ ${evt.message}`,
          };
        }
        return m;
      })
    );
  };

  const sendChat = async (textOverride?: string) => {
    const text = (textOverride ?? input).trim();
    if (!text || isStreaming) return;
    setInput("");
    setIsStreaming(true);

    const userMsg: ChatMessage = {
      id: uid(),
      role: "user",
      content: text,
      createdAt: Date.now(),
    };
    const assistantId = uid();
    const assistantMsg: ChatMessage = {
      id: assistantId,
      role: "assistant",
      content: "",
      tools: [],
      cards: [],
      createdAt: Date.now(),
    };

    const nextHistory = [
      ...messages.map((m) => ({ role: m.role, content: m.content })),
      { role: "user" as const, content: text },
    ];

    setMessages((prev) => [...prev, userMsg, assistantMsg]);

    try {
      const res = await gatewayFetch("chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: nextHistory,
          anchor,
          sessionState,
          hostShell: webShellManifest,
        }),
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? { ...m, content: `请求失败 (${res.status})：${errText.slice(0, 180)}` }
              : m
          )
        );
        return;
      }

      const reader = res.body?.getReader();
      if (!reader) return;
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          try {
            const evt = JSON.parse(trimmed) as StreamEvent;
            if (evt.type === "done") return;
            applyStreamEvent(assistantId, evt);
          } catch {
            // skip
          }
        }
      }
    } catch {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId ? { ...m, content: "网络连接中断，请重试。" } : m
        )
      );
    } finally {
      setIsStreaming(false);
      setReflectingMessageId(null);
    }
  };

  const gpsPluginEnabled = useMemo(() => {
    const p = plugins.find((x) => x.manifest.id === "olsa.context.location.gps");
    return p ? p.enabled : true;
  }, [plugins]);

  const manualLocationEnabled = useMemo(() => {
    const p = plugins.find((x) => x.manifest.id === "olsa.context.location.manual");
    return p ? p.enabled : true;
  }, [plugins]);

  useEffect(() => {
    if (!gpsPluginEnabled && anchor?.source === "gps") {
      setAnchor(null);
    }
  }, [gpsPluginEnabled, anchor]);

  const handleRequestGps = () => {
    if (!gpsPluginEnabled) {
      setLocationNote("端侧 GPS 插件当前已关闭，请在「插槽 → 个人上下文」重新开启。");
      return;
    }
    if (!navigator.geolocation) {
      setLocationNote("当前浏览器不支持 GPS 定位，请手动输入城市或商圈。");
      return;
    }
    setLocating(true);
    setLocationNote(null);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const { latitude, longitude } = pos.coords;
          const res = await gatewayFetch("geocode", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ lat: latitude, lng: longitude }),
          });
          const d = (await res.json()) as { label?: string };
          setAnchor({
            lat: latitude,
            lng: longitude,
            label: d.label || `${latitude.toFixed(3)}, ${longitude.toFixed(3)}`,
            source: "gps",
            precision: "exact_gps",
            freshness: "live_moving",
            providerId: "olsa.context.location.gps",
          });
          setLocationEditorOpen(false);
        } catch {
          setLocationNote("定位解析失败，请手动输入位置。");
        } finally {
          setLocating(false);
        }
      },
      () => {
        setLocating(false);
        setLocationNote("未能获取定位权限，请手动输入城市或商圈。");
      },
      { timeout: 8000 }
    );
  };

  const handleManualGeocode = async () => {
    const q = manualLocationInput.trim();
    if (!q) return;
    setLocating(true);
    setLocationNote(null);
    try {
      const res = await gatewayFetch("geocode", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: q }),
      });
      const d = (await res.json()) as {
        ok?: boolean;
        lat?: number;
        lng?: number;
        label?: string;
        error?: string;
      };
      if (d.ok && d.lat !== undefined && d.lng !== undefined) {
        setAnchor({
          lat: d.lat,
          lng: d.lng,
          label: d.label || q,
          source: "manual",
          precision: "district_manual",
          freshness: "static_planned",
          providerId: "olsa.context.location.manual",
        });
        setManualLocationInput("");
        setLocationEditorOpen(false);
      } else {
        setLocationNote(d.error || "未找到该地点，请换个写法。");
      }
    } finally {
      setLocating(false);
    }
  };

  const handleRecompareHotel = async (params: {
    hotelName: string;
    city: string;
    checkIn: string;
    checkOut: string;
    adults: number;
  }) => {
    const res = await gatewayFetch("hotel-recompare", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params),
    });
    const d = (await res.json()) as { ok?: boolean; card?: OlsaCard };
    if (d.ok && d.card) {
      setMessages((prev) => [
        ...prev,
        {
          id: uid(),
          role: "assistant",
          content: `已刷新「${params.hotelName}」${params.checkIn} → ${params.checkOut}（${params.adults} 成人）同条件比价。`,
          cards: [d.card!],
          createdAt: Date.now(),
        },
      ]);
    }
  };

  const handleDismissGap = async (gapId: string) => {
    const res = await gatewayFetch("plugins", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "dismiss_gap", gapId }),
    });
    const d = (await res.json()) as { dismissedGapIds?: string[] };
    if (d.dismissedGapIds) setDismissedGapIds(d.dismissedGapIds);
  };

  const openHubForPlugin = (pluginId: string | null) => {
    setHubInitialTab("core");
    setHubFocusWishlist(false);
    setHubFocusPluginId(pluginId);
    setHubOpen(true);
  };

  const openHubForSurface = () => {
    setHubInitialTab("surface");
    setHubFocusWishlist(false);
    setHubFocusPluginId(null);
    setHubOpen(true);
  };

  const openHubForExternal = () => {
    setHubInitialTab("external");
    setHubFocusWishlist(false);
    setHubFocusPluginId(null);
    setHubOpen(true);
  };

  const readyExternalExtensions = useMemo(
    () =>
      externalExtensions.filter((e) => e.enabled && e.status === "ready"),
    [externalExtensions]
  );

  const openHubForWishlist = () => {
    setHubInitialTab("core");
    setHubFocusPluginId(null);
    setHubFocusWishlist(true);
    setHubOpen(true);
  };

  const handleResetSession = () => {
    if (isStreaming) return;
    setMessages([]);
    setSessionState(null);
  };

  const locationBarSurfacePlugin =
    resolveSurfacePlugin<LocationAnchorPluginProps>(
      "ui.chrome.location",
      surfacePrefs
    );

  const sessionLedgerPlugin = resolveSurfacePlugin<SessionLedgerPluginProps>(
    "ui.chrome.session_ledger",
    surfacePrefs
  );

  return (
    <div className="mx-auto flex h-[100dvh] w-full max-w-2xl flex-col bg-[#09090b]">
      {/* Top Bar */}
      <header className="shrink-0 border-b border-zinc-800/80 bg-[#0b0b0e]/95 px-3.5 pb-2.5 pt-[calc(0.65rem+var(--safe-top))] backdrop-blur-md">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            {/* OLSA Brand Mark — Plan B Modular Aperture */}
            <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/12 bg-[#09090B] shadow-sm">
              <svg viewBox="0 0 128 128" className="h-7 w-7" fill="none">
                <rect x="44" y="20" width="60" height="18" rx="9" fill="#FF4D2A" />
                <rect x="90" y="46" width="18" height="60" rx="9" fill="#FAFAFA" />
                <rect x="24" y="90" width="60" height="18" rx="9" fill="#FAFAFA" />
                <rect x="20" y="22" width="18" height="60" rx="9" fill="#A1A1AA" />
              </svg>
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-[15px] font-bold tracking-tight text-zinc-50">
                  OLSA
                </span>
                <span className="shrink-0 whitespace-nowrap rounded border border-white/10 bg-white/[0.06] px-1.5 py-0.5 font-mono text-[9.5px] font-medium text-zinc-300">
                  v0.3 · Web Shell
                </span>
              </div>
              <p className="truncate text-[10.5px] text-zinc-500">
                Open Local Service Agent
                {llmModel ? ` · ${llmModel.split("/").pop()}` : ""}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => openHubForPlugin(null)}
              className="flex items-center gap-1.5 rounded-full border border-zinc-700/80 bg-zinc-900 px-2.5 py-1.5 text-[11px] font-medium text-zinc-100 hover:border-zinc-500 active:scale-95"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-[#FF4D2A]" />
              <span>插槽</span>
              <span className="rounded-full bg-zinc-800 px-1.5 font-mono text-[10px] font-semibold text-zinc-300">
                {activePluginsCount}/{plugins.length || 15}
              </span>
            </button>

            <button
              type="button"
              onClick={openHubForSurface}
              title="Surface 界面插件（卡片版式 / 过程折叠开关）"
              className="rounded-full border border-zinc-800 bg-zinc-900/90 p-1.5 text-zinc-300 hover:border-zinc-600 hover:text-zinc-50 active:bg-zinc-800"
            >
              <LayoutGrid className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => setMemoryOpen(true)}
              title="个人偏好记忆"
              className="rounded-full border border-zinc-800 bg-zinc-900/90 p-1.5 text-zinc-300 hover:border-zinc-600 hover:text-zinc-50 active:bg-zinc-800"
            >
              <BrainCircuit className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => setModelSettingsOpen(true)}
              title="模型配置"
              className={`rounded-full border p-1.5 active:bg-zinc-800 ${
                llmConfigured
                  ? "border-zinc-800 bg-zinc-900/90 text-zinc-300 hover:border-zinc-600"
                  : "border-[#FF4D2A]/70 bg-[#FF4D2A]/15 text-[#FF7A5E]"
              }`}
            >
              <Settings className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => setQrOpen(true)}
              title="手机扫码"
              className="rounded-full border border-zinc-800 bg-zinc-900/90 p-1.5 text-zinc-300 hover:border-zinc-600 active:bg-zinc-800"
            >
              <QrCode className="h-4 w-4" />
            </button>

            {messages.length > 0 && (
              <button
                type="button"
                onClick={handleResetSession}
                title="新对话"
                className="rounded-full border border-zinc-800 bg-zinc-900/90 p-1.5 text-zinc-300 hover:border-zinc-600 active:bg-zinc-800"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* Location Anchor (Pluggable ui.chrome.location + Client GPS/Manual Plugins) + Live Capability Strip */}
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          {locationBarSurfacePlugin &&
            locationBarSurfacePlugin.render({
              anchor,
              gpsEnabled: gpsPluginEnabled,
              manualEnabled: manualLocationEnabled,
              onToggleEditor: () => setLocationEditorOpen((v) => !v),
            })}

          <button
            type="button"
            onClick={() => openHubForPlugin(null)}
            className="no-scrollbar flex items-center gap-1 overflow-x-auto text-[10px]"
          >
            {activeSlotRibbon.map((item) => {
              const enhanced = item.p && item.p.manifest.tier !== "fallback";
              return (
                <span
                  key={item.label}
                  className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 ${
                    enhanced
                      ? "border-zinc-700/90 bg-zinc-900 text-zinc-200"
                      : "border-zinc-800/80 bg-zinc-950 text-zinc-500"
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      enhanced ? "bg-emerald-400" : "bg-zinc-600"
                    }`}
                  />
                  {item.label}: {item.p?.manifest.shortName || "未挂载"}
                </span>
              );
            })}
            {externalExtensions.length > 0 && (
              <span
                onClick={(e) => {
                  e.stopPropagation();
                  openHubForExternal();
                }}
                className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 ${
                  readyExternalExtensions.length > 0
                    ? "border-[#FF4D2A]/45 bg-[#FF4D2A]/10 text-zinc-100"
                    : "border-zinc-800 bg-zinc-900 text-zinc-400"
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    readyExternalExtensions.length > 0
                      ? "bg-[#FF4D2A]"
                      : "bg-zinc-500"
                  }`}
                />
                MCP {readyExternalExtensions.length}/{externalExtensions.length}
              </span>
            )}
          </button>
        </div>

        {/* Inline Location Anchor Editor */}
        {locationEditorOpen && (
          <div className="mt-2 rounded-xl border border-white/10 bg-zinc-900/95 p-2.5">
            <div className="flex gap-1.5">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-500" />
                <input
                  value={manualLocationInput}
                  onChange={(e) => setManualLocationInput(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleManualGeocode()}
                  placeholder="输入城市或商圈，如：上海静安寺 / Tokyo Shibuya"
                  className="w-full rounded-lg border border-white/10 bg-zinc-950 py-1.5 pl-8 pr-2.5 text-xs text-zinc-100 outline-none focus:border-amber-400/60"
                />
              </div>
              <button
                type="button"
                disabled={locating}
                onClick={handleManualGeocode}
                className="rounded-lg bg-[#FAFAFA] px-3 py-1.5 text-xs font-semibold text-[#09090B] hover:bg-zinc-200"
              >
                定位
              </button>
              {gpsPluginEnabled ? (
                <button
                  type="button"
                  disabled={locating}
                  onClick={handleRequestGps}
                  title="使用端侧实时 GPS 定位"
                  className="rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 text-zinc-100 hover:border-[#FF4D2A]/60 hover:text-[#FF7A5E]"
                >
                  <LocateFixed className="h-3.5 w-3.5" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => openHubForPlugin("olsa.context.location.gps")}
                  title="端侧 GPS 插件已关闭，点击前往开启"
                  className="rounded-lg border border-zinc-800 bg-zinc-900 px-2 text-[10px] text-zinc-500 hover:text-zinc-200"
                >
                  GPS 已关
                </button>
              )}
              {anchor && (
                <button
                  type="button"
                  onClick={() => {
                    setAnchor(null);
                    setLocationEditorOpen(false);
                  }}
                  title="清除位置"
                  className="rounded-lg border border-white/10 bg-white/5 px-2 text-zinc-400"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            {locationNote && (
              <p className="mt-1.5 text-[10.5px] text-amber-300">{locationNote}</p>
            )}
          </div>
        )}

        {/* Pluggable Multi-Turn SessionState Ledger Strip (ui.chrome.session_ledger) */}
        {sessionLedgerPlugin && sessionState && (
          <div>{sessionLedgerPlugin.render({ sessionState })}</div>
        )}
      </header>

      {/* Main Scrollable Stream */}
      <main className="flex-1 overflow-y-auto px-3.5 py-4">
        {messages.length === 0 ? (
          <div className="mx-auto flex max-w-lg flex-col items-center pt-8 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-zinc-800 bg-[#111114] shadow-xl">
              <svg viewBox="0 0 128 128" className="h-11 w-11" fill="none">
                <rect x="44" y="20" width="60" height="18" rx="9" fill="#FF4D2A" />
                <rect x="90" y="46" width="18" height="60" rx="9" fill="#FAFAFA" />
                <rect x="24" y="90" width="60" height="18" rx="9" fill="#FAFAFA" />
                <rect x="20" y="22" width="18" height="60" rx="9" fill="#A1A1AA" />
              </svg>
            </div>
            <h1 className="mt-4 text-lg font-semibold tracking-tight text-zinc-50">
              OLSA · 开放式本地生活智能体
            </h1>
            <p className="mt-1.5 max-w-md text-xs leading-relaxed text-zinc-400">
              以 5 大生服原语（Place / Offer / Route / State / Gap）解耦大脑、能力插件与原子界面；支持零适配外部 MCP 接入、端侧 GPS 开关与会后语义自省。
            </p>

            {!llmConfigured && (
              <button
                type="button"
                onClick={() => setModelSettingsOpen(true)}
                className="mt-4 rounded-xl bg-[#FF4D2A] px-4 py-2 text-xs font-semibold text-white shadow-md hover:bg-[#ff5e3d]"
              >
                先配置大模型 API Key 开启对话
              </button>
            )}

            <div className="mt-6 grid w-full grid-cols-1 gap-2 sm:grid-cols-2">
              {STARTER_PROMPTS.map((item) => (
                <button
                  key={item.tag}
                  type="button"
                  onClick={() => sendChat(item.text)}
                  className="group rounded-2xl border border-zinc-800/90 bg-[#111114] p-3.5 text-left transition-colors hover:border-zinc-600 active:scale-[0.99]"
                >
                  <div className="flex items-center gap-1.5 text-[10.5px] font-semibold text-zinc-300">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#FF4D2A]" />
                    {item.tag}
                  </div>
                  <p className="mt-1.5 line-clamp-2 text-[12px] leading-relaxed text-zinc-400 group-hover:text-zinc-200">
                    {item.text}
                  </p>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <MessageStream
            messages={messages}
            plugins={plugins}
            surfacePrefs={surfacePrefs}
            reflectingMessageId={reflectingMessageId}
            onRecompareHotel={handleRecompareHotel}
            onConfigurePlugin={(pid) => openHubForPlugin(pid)}
            onOpenWishlist={openHubForWishlist}
            onRerunPrompt={(prompt) => sendChat(prompt)}
            onDismissGap={handleDismissGap}
          />
        )}
        <div ref={bottomRef} />
      </main>

      {/* Bottom Composer */}
      <footer className="shrink-0 border-t border-zinc-800/80 bg-[#0b0b0e]/95 px-3.5 pb-[calc(0.75rem+var(--safe-bottom))] pt-2.5 backdrop-blur-md">
        <div className="flex items-end gap-2 rounded-2xl border border-zinc-800 bg-[#111114] p-1.5 focus-within:border-zinc-600">
          <textarea
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                sendChat();
              }
            }}
            placeholder={
              isStreaming
                ? "OLSA 正在调用能力插件并核验事实…"
                : "问找店、机票/酒店比价、多轮筛选或防折返行程…"
            }
            className="max-h-28 flex-1 resize-none bg-transparent px-2.5 py-2 text-[13.5px] leading-snug text-zinc-100 placeholder-zinc-500 outline-none"
          />
          <button
            type="button"
            disabled={isStreaming || !input.trim()}
            onClick={() => sendChat()}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FF4D2A] text-white transition-opacity disabled:opacity-30 hover:bg-[#ff5e3d]"
          >
            <ArrowUp className="h-4 w-4" />
          </button>
        </div>
      </footer>

      {/* Dynamic Drawers */}
      <CapabilitiesHubDrawer
        open={hubOpen}
        focusPluginId={hubFocusPluginId}
        focusWishlist={hubFocusWishlist}
        initialTab={hubInitialTab}
        plugins={plugins}
        externalExtensions={externalExtensions}
        surfacePrefs={surfacePrefs}
        hostShellManifest={webShellManifest}
        gatewayVersion={handshakeInfo?.gatewayVersion}
        connectedShells={connectedShells}
        wishlist={wishlist}
        dismissedGapCount={dismissedGapIds.length}
        onClose={() => {
          setHubOpen(false);
          setHubFocusPluginId(null);
          setHubFocusWishlist(false);
        }}
        onGatewayChanged={() => {
          refreshSystemState();
        }}
        onPluginsUpdated={(
          nextPlugins,
          nextDismissed,
          nextWishlist,
          nextSurface,
          nextExternal
        ) => {
          setPlugins(nextPlugins);
          if (nextDismissed) setDismissedGapIds(nextDismissed);
          if (nextWishlist) setWishlist(nextWishlist);
          if (nextSurface) {
            setSurfacePrefs(nextSurface);
            // Re-handshake with Gateway whenever Shell primitive support changes
            performShellHandshake(buildWebHostShellManifest(nextSurface))
              .then((hs) => {
                setHandshakeInfo(hs);
                setConnectedShells(hs.connectedShells || []);
              })
              .catch(() => {});
          }
          if (nextExternal) setExternalExtensions(nextExternal);
        }}
      />

      <ModelSettingsDrawer
        open={modelSettingsOpen}
        onClose={() => setModelSettingsOpen(false)}
        onSaved={(llm: MaskedLLMConfig) => {
          setLlmConfigured(llm.hasApiKey);
          setLlmModel(llm.model);
          refreshSystemState();
        }}
      />

      <MemoryDrawer
        open={memoryOpen}
        onClose={() => setMemoryOpen(false)}
        onOpenSocialImport={() => openHubForPlugin("olsa.context.social-import")}
      />

      <QrShareDrawer open={qrOpen} onClose={() => setQrOpen(false)} />
    </div>
  );
}
