import fs from "node:fs";
import path from "node:path";
import {
  maskSecretValue,
  toExternalExtensionView,
  type CapabilityUpgradeSuggestion,
  type CapabilityWishlistEntry,
  type ExternalExtensionConfig,
  type ExternalExtensionStatusView,
  type HostShellManifest,
  type LLMConfig,
  type MaskedLLMConfig,
  type OlsaWorkspaceConfig,
  type RegisteredShellRecord,
  type SurfaceSlotPreference,
} from "@olsa/core";

export function resolveOlsaDataDir(): string {
  if (process.env.OLSA_DATA_DIR?.trim()) {
    return path.resolve(process.env.OLSA_DATA_DIR.trim());
  }
  const cwd = process.cwd();
  const candidates = [
    path.join(cwd, ".data"),
    path.join(cwd, "apps/surface/.data"),
    path.resolve(cwd, "../../apps/surface/.data"),
  ];
  for (const c of candidates) {
    if (fs.existsSync(path.join(c, "olsa-config.json"))) return c;
  }
  return path.join(cwd, ".data");
}

function dataFile(name: string): string {
  return path.join(resolveOlsaDataDir(), name);
}

export const DEFAULT_WORKSPACE_CONFIG: OlsaWorkspaceConfig = {
  llm: {
    provider: "openai-compatible",
    baseUrl: "https://openrouter.ai/api/v1",
    apiKey: "",
    model: "",
  },
  plugins: {},
  surface: {},
  externalExtensions: [],
  dismissedGapIds: [],
};

export const DEFAULT_TASTE_PROFILE = `# 我的本地生活与旅行偏好档案

> 本文件纯本地保存在 \`.data/taste-profile.md\`，可在「记忆」抽屉随时编辑。OLSA 会按此偏好做取舍、避雷与酒店权益计算。

## 常驻与近期出行
- 当前状态：支持顶部随时用 GPS 或手动输入锚定位置
- 关注城市：按需填写

## 酒店会籍与住宿偏好
- 取消政策：默认优先看「可免费取消」价格，只有不可退便宜 >12% 且行程铁定不改时才考虑预付
- 会籍与积分：待填（例如：万豪白金、凯悦环球客、洲际白金等——填上后 Agent 会自动测算官网直订 SNP/升房/含早是否比 OTA 省几块钱更值）
- 房间雷区：看重隔音、窗户通风、街区安全性与离地铁步行 ≤ 8 分钟

## 餐饮口味与雷区
- 偏好风格：偏爱本地人常去的独立小馆、自然酒 Bistro、精品咖啡与氛围克制的酒吧
- 明确雷区：反感纯网红打卡、靠排队制造饥饿营销或明显游客税的店
- 饮食忌口：待填

## 行程节奏与步行阈值
- 步行节奏：单段步行尽量 ≤ 20 分钟；同片区顺路串联，绝不东西对角折返跑
- 每日密度：每天核心点位 3–4 个，留出喝咖啡发呆与临时改计划的余量
- 受阻预案：遇雨天、闭馆或排队 >45 分钟时，顺手给 10 分钟步行内的平替
`;

function ensureDataDir(): string {
  const dir = resolveOlsaDataDir();
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  return dir;
}

function writeAtomic(filePath: string, content: string, mode = 0o600) {
  ensureDataDir();
  const tmp = `${filePath}.tmp.${Date.now()}.${Math.random().toString(36).slice(2, 6)}`;
  fs.writeFileSync(tmp, content, { mode });
  fs.renameSync(tmp, filePath);
}

export function readWorkspaceConfig(): OlsaWorkspaceConfig {
  ensureDataDir();
  const cfgFile = dataFile("olsa-config.json");
  if (!fs.existsSync(cfgFile)) {
    writeAtomic(cfgFile, JSON.stringify(DEFAULT_WORKSPACE_CONFIG, null, 2));
    return structuredClone(DEFAULT_WORKSPACE_CONFIG);
  }
  try {
    const raw = JSON.parse(
      fs.readFileSync(cfgFile, "utf-8")
    ) as Partial<OlsaWorkspaceConfig>;
    return {
      llm: {
        provider: raw.llm?.provider ?? DEFAULT_WORKSPACE_CONFIG.llm.provider,
        baseUrl: raw.llm?.baseUrl ?? DEFAULT_WORKSPACE_CONFIG.llm.baseUrl,
        apiKey: raw.llm?.apiKey ?? "",
        model: raw.llm?.model ?? "",
      },
      plugins: raw.plugins && typeof raw.plugins === "object" ? raw.plugins : {},
      surface: raw.surface && typeof raw.surface === "object" ? raw.surface : {},
      externalExtensions: Array.isArray(raw.externalExtensions)
        ? raw.externalExtensions
        : [],
      dismissedGapIds: Array.isArray(raw.dismissedGapIds) ? raw.dismissedGapIds : [],
    };
  } catch {
    return structuredClone(DEFAULT_WORKSPACE_CONFIG);
  }
}

export function writeLLMConfig(partial: Partial<LLMConfig>): OlsaWorkspaceConfig {
  const current = readWorkspaceConfig();
  const next: OlsaWorkspaceConfig = {
    ...current,
    llm: {
      provider: partial.provider ?? current.llm.provider,
      baseUrl: (partial.baseUrl ?? current.llm.baseUrl).trim().replace(/\/+$/, ""),
      apiKey:
        partial.apiKey !== undefined ? partial.apiKey.trim() : current.llm.apiKey,
      model: (partial.model ?? current.llm.model).trim(),
    },
  };
  writeAtomic(dataFile("olsa-config.json"), JSON.stringify(next, null, 2));
  return next;
}

export function updatePluginConfig(
  pluginId: string,
  patch: {
    enabled?: boolean;
    settings?: Record<string, string>;
    clearKeys?: string[];
  }
): OlsaWorkspaceConfig {
  const current = readWorkspaceConfig();
  const existing = current.plugins[pluginId] || { enabled: true, settings: {} };
  const mergedSettings: Record<string, string> = { ...existing.settings };

  if (patch.clearKeys) {
    for (const k of patch.clearKeys) delete mergedSettings[k];
  }
  if (patch.settings) {
    for (const [k, v] of Object.entries(patch.settings)) {
      if (v !== undefined) mergedSettings[k] = v;
    }
  }

  const next: OlsaWorkspaceConfig = {
    ...current,
    plugins: {
      ...current.plugins,
      [pluginId]: {
        ...existing,
        enabled: patch.enabled ?? existing.enabled,
        settings: mergedSettings,
      },
    },
  };
  writeAtomic(dataFile("olsa-config.json"), JSON.stringify(next, null, 2));
  return next;
}

export function updateSurfaceSlotPreference(
  slotId: string,
  patch: Partial<SurfaceSlotPreference>
): OlsaWorkspaceConfig {
  const current = readWorkspaceConfig();
  const existing = current.surface[slotId] || { enabled: true, activePluginId: "" };
  const next: OlsaWorkspaceConfig = {
    ...current,
    surface: {
      ...current.surface,
      [slotId]: {
        enabled: patch.enabled ?? existing.enabled,
        activePluginId: patch.activePluginId ?? existing.activePluginId,
      },
    },
  };
  writeAtomic(dataFile("olsa-config.json"), JSON.stringify(next, null, 2));
  return next;
}

export function dismissCapabilityGap(gapId: string): OlsaWorkspaceConfig {
  const current = readWorkspaceConfig();
  const set = new Set(current.dismissedGapIds);
  set.add(gapId);
  const next: OlsaWorkspaceConfig = {
    ...current,
    dismissedGapIds: [...set],
  };
  writeAtomic(dataFile("olsa-config.json"), JSON.stringify(next, null, 2));
  return next;
}

export function resetDismissedGaps(): OlsaWorkspaceConfig {
  const current = readWorkspaceConfig();
  const next: OlsaWorkspaceConfig = { ...current, dismissedGapIds: [] };
  writeAtomic(dataFile("olsa-config.json"), JSON.stringify(next, null, 2));
  return next;
}

export function getMaskedExternalExtensions(): ExternalExtensionStatusView[] {
  const cfg = readWorkspaceConfig();
  return cfg.externalExtensions.map(toExternalExtensionView);
}

export function upsertExternalExtension(
  ext: ExternalExtensionConfig
): OlsaWorkspaceConfig {
  const current = readWorkspaceConfig();
  const filtered = current.externalExtensions.filter(
    (item) => item.id !== ext.id && item.mcpUrl !== ext.mcpUrl
  );
  const next: OlsaWorkspaceConfig = {
    ...current,
    externalExtensions: [ext, ...filtered],
  };
  writeAtomic(dataFile("olsa-config.json"), JSON.stringify(next, null, 2));
  return next;
}

export function toggleExternalExtension(
  id: string,
  enabled: boolean
): OlsaWorkspaceConfig {
  const current = readWorkspaceConfig();
  const next: OlsaWorkspaceConfig = {
    ...current,
    externalExtensions: current.externalExtensions.map((item) =>
      item.id === id ? { ...item, enabled } : item
    ),
  };
  writeAtomic(dataFile("olsa-config.json"), JSON.stringify(next, null, 2));
  return next;
}

export function removeExternalExtension(id: string): OlsaWorkspaceConfig {
  const current = readWorkspaceConfig();
  const next: OlsaWorkspaceConfig = {
    ...current,
    externalExtensions: current.externalExtensions.filter((item) => item.id !== id),
  };
  writeAtomic(dataFile("olsa-config.json"), JSON.stringify(next, null, 2));
  return next;
}

export function getMaskedLLMConfig(): MaskedLLMConfig {
  const cfg = readWorkspaceConfig();
  return {
    provider: cfg.llm.provider,
    baseUrl: cfg.llm.baseUrl,
    model: cfg.llm.model,
    hasApiKey: Boolean(cfg.llm.apiKey),
    apiKeyPreview: maskSecretValue(cfg.llm.apiKey),
  };
}

export function readTasteProfile(): string {
  ensureDataDir();
  const profileFile = dataFile("taste-profile.md");
  if (!fs.existsSync(profileFile)) {
    writeAtomic(profileFile, DEFAULT_TASTE_PROFILE);
    return DEFAULT_TASTE_PROFILE;
  }
  return fs.readFileSync(profileFile, "utf-8");
}

export function writeTasteProfile(content: string): string {
  const clean = content.replace(/\r\n/g, "\n").trim() + "\n";
  writeAtomic(dataFile("taste-profile.md"), clean);
  return clean;
}

export function appendTasteProfile(section: string, note: string): string {
  const current = readTasteProfile();
  const cleanNote = note.trim().replace(/^[-*]\s*/, "");
  const bullet = `- ${cleanNote}`;
  const headingRegex = new RegExp(
    `(^##\\s+.*${section.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}.*$)`,
    "m"
  );
  if (headingRegex.test(current)) {
    const updated = current.replace(headingRegex, `$1\n${bullet}`);
    return writeTasteProfile(updated);
  }
  return writeTasteProfile(`${current.trim()}\n\n## ${section}\n${bullet}\n`);
}

export function readMobileAccessInfo(): { url: string | null; qrSvg: string | null } {
  const urlFile = dataFile("mobile-url.txt");
  const qrFile = dataFile("mobile-access.svg");
  const url = fs.existsSync(urlFile)
    ? fs.readFileSync(urlFile, "utf-8").trim() || null
    : null;
  const qrSvg = fs.existsSync(qrFile)
    ? fs.readFileSync(qrFile, "utf-8") || null
    : null;
  return { url, qrSvg };
}

export function readCapabilityWishlist(): CapabilityWishlistEntry[] {
  const wishlistFile = dataFile("capability-wishlist.json");
  ensureDataDir();
  if (!fs.existsSync(wishlistFile)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(wishlistFile, "utf-8"));
    return Array.isArray(parsed) ? (parsed as CapabilityWishlistEntry[]) : [];
  } catch {
    return [];
  }
}

export function recordCapabilityWishlist(
  suggestions: CapabilityUpgradeSuggestion[],
  userQuery: string
): CapabilityWishlistEntry[] {
  const list = readCapabilityWishlist();
  const byId = new Map<string, CapabilityWishlistEntry>(
    list.map((item) => [item.gapId, item])
  );
  const now = new Date().toISOString();
  const cleanQuery = userQuery.trim().slice(0, 80);

  let changed = false;
  for (const s of suggestions) {
    if (s.installKind !== "community_roadmap") continue;
    changed = true;
    const existing = byId.get(s.gapId);
    if (existing) {
      const nextSamples = cleanQuery
        ? [cleanQuery, ...existing.sampleQueries.filter((q) => q !== cleanQuery)].slice(0, 3)
        : existing.sampleQueries;
      byId.set(s.gapId, {
        ...existing,
        title: s.wishlistTitle || existing.title,
        lastGapSummary: s.gapSummary,
        upgradeBenefit: s.upgradeBenefit,
        hitCount: existing.hitCount + 1,
        lastSeenAt: now,
        sampleQueries: nextSamples,
      });
    } else {
      byId.set(s.gapId, {
        gapId: s.gapId,
        title: s.wishlistTitle || s.targetPluginName,
        slot: s.slot,
        pillarId: s.pillarId,
        pillarLabel: s.pillarLabel,
        lastGapSummary: s.gapSummary,
        upgradeBenefit: s.upgradeBenefit,
        hitCount: 1,
        lastSeenAt: now,
        sampleQueries: cleanQuery ? [cleanQuery] : [],
      });
    }
  }

  const next = [...byId.values()].sort(
    (a, b) => b.hitCount - a.hitCount || b.lastSeenAt.localeCompare(a.lastSeenAt)
  );
  if (changed) {
    writeAtomic(dataFile("capability-wishlist.json"), JSON.stringify(next, null, 2));
  }
  return next;
}

export function removeWishlistEntry(gapId: string): CapabilityWishlistEntry[] {
  const next = readCapabilityWishlist().filter((item) => item.gapId !== gapId);
  writeAtomic(dataFile("capability-wishlist.json"), JSON.stringify(next, null, 2));
  return next;
}

/* ---------------- Registered Host Shells Ledger ---------------- */

export function readRegisteredShells(): RegisteredShellRecord[] {
  const file = dataFile("shells.json");
  ensureDataDir();
  if (!fs.existsSync(file)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf-8"));
    return Array.isArray(parsed) ? (parsed as RegisteredShellRecord[]) : [];
  } catch {
    return [];
  }
}

export function recordHostShellHandshake(
  manifest: HostShellManifest
): RegisteredShellRecord[] {
  const list = readRegisteredShells().filter((r) => r.manifest.id !== manifest.id);
  const next: RegisteredShellRecord[] = [
    { manifest, lastSeenAt: new Date().toISOString() },
    ...list,
  ].slice(0, 12);
  writeAtomic(dataFile("shells.json"), JSON.stringify(next, null, 2));
  return next;
}
