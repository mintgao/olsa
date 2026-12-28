import type { LLMConfig, PluginUserConfig } from "../schema/config";
import type {
  AuthState,
  CapabilitySlot,
  LocationAnchor,
  PluginTier,
  RegionTag,
} from "../schema/domain";
import type {
  ContextBlock,
  ContextPlugin,
  GeoPlugin,
  HotelCommercePlugin,
  MaskedPluginFieldValue,
  OlsaPlugin,
  PluginRuntimeContext,
  PluginStatusView,
  RealityPlugin,
  ReviewsPlugin,
  RoutingPlugin,
} from "../plugin/types";

const CN_CITY_PATTERN =
  /(北京|上海|广州|深圳|杭州|成都|重庆|南京|苏州|武汉|西安|长沙|厦门|青岛|天津|大连|沈阳|郑州|济南|福州|宁波|无锡|合肥|昆明|贵阳|南宁|海口|三亚|哈尔滨|长春|太原|石家庄|乌鲁木齐|拉萨|大理|丽江|珠海|佛山|东莞|静安|徐汇|黄浦|长宁|浦东|朝阳|海淀|三里屯|望京|陆家嘴|新天地|武康路|安福路|巨鹿路|太古里|春熙路|beijing|shanghai|guangzhou|shenzhen|hangzhou|chengdu|chongqing|nanjing|suzhou|wuhan|xi'?an|changsha|xiamen|sanya)/i;

const JP_PATTERN = /(东京|大阪|京都|福冈|札幌|冲绳|镰仓|箱根|横滨|名古屋|奈良|神户|tokyo|osaka|kyoto|fukuoka|sapporo|okinawa|shibuya|shinjuku|ginza|roppongi)/i;
const US_PATTERN = /(纽约|旧金山|洛杉矶|芝加哥|西雅图|波士顿|迈阿密|圣迭戈|拉斯维加斯|奥斯汀|华盛顿|夏威夷|new york|nyc|manhattan|brooklyn|san francisco|los angeles|chicago|seattle|boston|miami|san diego|las vegas|austin)/i;
const EU_PATTERN = /(伦敦|巴黎|罗马|米兰|巴塞罗那|马德里|阿姆斯特丹|柏林|慕尼黑|苏黎世|维也纳|里斯本|布拉格|london|paris|rome|milan|barcelona|madrid|amsterdam|berlin|munich|zurich|vienna|lisbon|prague)/i;

export function detectRegion(
  text?: string,
  anchor?: LocationAnchor | null
): RegionTag {
  const s = (text || "").trim();
  if (s) {
    if (JP_PATTERN.test(s)) return "JP";
    if (US_PATTERN.test(s)) return "US";
    if (EU_PATTERN.test(s)) return "EU";
    if (CN_CITY_PATTERN.test(s)) return "CN";
  }
  if (anchor) {
    const inChinaBox =
      anchor.lat >= 18 && anchor.lat <= 54 && anchor.lng >= 73 && anchor.lng <= 135;
    if (inChinaBox && !JP_PATTERN.test(anchor.label)) return "CN";
    if (JP_PATTERN.test(anchor.label)) return "JP";
    if (US_PATTERN.test(anchor.label)) return "US";
    if (EU_PATTERN.test(anchor.label)) return "EU";
  }
  return "GLOBAL";
}

export function formatAuthStateLabel(state: AuthState): string {
  switch (state) {
    case "zero_key":
      return "免 Key 可用";
    case "api_authenticated":
      return "API 已授权";
    case "guest_public":
      return "公开游客态";
    case "logged_in_session":
      return "本机登录态";
    case "local_imported":
      return "本地已导入";
    case "device_granted":
      return "设备端侧已启用";
    case "unconfigured":
      return "未配置";
  }
}

export function maskSecretValue(val?: string): string {
  if (!val) return "";
  if (val.length <= 8) return "••••";
  return `${val.slice(0, 4)}••••${val.slice(-4)}`;
}

const TIER_WEIGHT: Record<PluginTier, number> = {
  personal_auth: 300,
  enhanced: 200,
  fallback: 100,
};

function regionMatchScore(pluginRegions: RegionTag[], target: RegionTag): number {
  if (pluginRegions.includes(target)) {
    // Exact regional specialization beats generic GLOBAL
    return target === "GLOBAL" ? 50 : 120;
  }
  if (target !== "CN" && pluginRegions.includes("GLOBAL")) {
    return 60;
  }
  if (target === "CN" && pluginRegions.includes("GLOBAL")) {
    return 25;
  }
  return 0;
}

export interface PluginRegistryOptions {
  llm: LLMConfig;
  pluginConfigs: Record<string, PluginUserConfig>;
  anchor?: LocationAnchor | null;
  readTextStore?: (key: string) => string;
  writeTextStore?: (key: string, value: string) => void;
  readTasteProfile?: () => string;
  appendTasteProfile?: (section: string, note: string) => string;
}

export class PluginRegistry {
  private readonly plugins = new Map<string, OlsaPlugin>();
  private readonly options: PluginRegistryOptions;

  constructor(options: PluginRegistryOptions) {
    this.options = options;
  }

  register(plugin: OlsaPlugin): void {
    this.plugins.set(plugin.manifest.id, plugin);
  }

  registerMany(plugins: OlsaPlugin[]): void {
    for (const p of plugins) this.register(p);
  }

  getPlugin(id: string): OlsaPlugin | undefined {
    return this.plugins.get(id);
  }

  getAllPlugins(): OlsaPlugin[] {
    return [...this.plugins.values()];
  }

  getUserConfig(pluginId: string): PluginUserConfig {
    const plugin = this.plugins.get(pluginId);
    const stored = this.options.pluginConfigs[pluginId];
    const defaultEnabled = plugin?.manifest.defaultEnabled ?? true;
    return {
      enabled: stored?.enabled ?? defaultEnabled,
      settings: stored?.settings ?? {},
      authStateOverride: stored?.authStateOverride,
    };
  }

  buildRuntimeContext(pluginId: string): PluginRuntimeContext {
    const ucfg = this.getUserConfig(pluginId);
    return {
      settings: ucfg.settings,
      llm: this.options.llm,
      anchor: this.options.anchor,
      authStateOverride: ucfg.authStateOverride,
      readTextStore: this.options.readTextStore,
      writeTextStore: this.options.writeTextStore,
      readTasteProfile: this.options.readTasteProfile,
      appendTasteProfile: this.options.appendTasteProfile,
    };
  }

  isPluginActive(pluginId: string): boolean {
    const plugin = this.plugins.get(pluginId);
    if (!plugin) return false;
    const ucfg = this.getUserConfig(pluginId);
    if (!ucfg.enabled) return false;
    return plugin.isReady(this.buildRuntimeContext(pluginId));
  }

  resolveSlot<T extends OlsaPlugin = OlsaPlugin>(
    slot: CapabilitySlot,
    region: RegionTag
  ): Array<{ plugin: T; ctx: PluginRuntimeContext; authState: AuthState; score: number }> {
    const candidates: Array<{
      plugin: T;
      ctx: PluginRuntimeContext;
      authState: AuthState;
      score: number;
    }> = [];

    for (const plugin of this.plugins.values()) {
      if (plugin.manifest.slot !== slot) continue;
      const ucfg = this.getUserConfig(plugin.manifest.id);
      if (!ucfg.enabled) continue;
      const ctx = this.buildRuntimeContext(plugin.manifest.id);
      if (!plugin.isReady(ctx)) continue;

      const rScore = regionMatchScore(plugin.manifest.regions, region);
      if (rScore === 0) continue;

      const authState = plugin.getAuthState(ctx);
      const authBonus = authState === "logged_in_session" ? 40 : 0;
      const score =
        rScore +
        TIER_WEIGHT[plugin.manifest.tier] +
        (plugin.manifest.priority ?? 0) +
        authBonus;

      candidates.push({
        plugin: plugin as T,
        ctx,
        authState,
        score,
      });
    }

    return candidates.sort((a, b) => b.score - a.score);
  }

  resolveGeo(region: RegionTag) {
    return this.resolveSlot<GeoPlugin>("geo", region);
  }

  resolveRouting(region: RegionTag) {
    return this.resolveSlot<RoutingPlugin>("routing", region);
  }

  resolveReviews(region: RegionTag) {
    return this.resolveSlot<ReviewsPlugin>("reviews", region);
  }

  resolveHotelCommerce(region: RegionTag) {
    return this.resolveSlot<HotelCommercePlugin>("commerce.hotel", region);
  }

  resolveReality(region: RegionTag) {
    return this.resolveSlot<RealityPlugin>("reality", region);
  }

  resolveContextPlugins(): Array<{
    plugin: ContextPlugin;
    ctx: PluginRuntimeContext;
    authState: AuthState;
  }> {
    return this.resolveSlot<ContextPlugin>("context", "GLOBAL").map(
      ({ plugin, ctx, authState }) => ({ plugin, ctx, authState })
    );
  }

  collectContextBlocks(): ContextBlock[] {
    const blocks: ContextBlock[] = [];
    for (const { plugin, ctx } of this.resolveContextPlugins()) {
      try {
        const blk = plugin.getContextBlock(ctx);
        if (blk && blk.content.trim()) {
          blocks.push(blk);
        }
      } catch {
        // isolate faulty context plugin
      }
    }
    return blocks;
  }

  listStatuses(): PluginStatusView[] {
    return [...this.plugins.values()].map((plugin) => {
      const ucfg = this.getUserConfig(plugin.manifest.id);
      const ctx = this.buildRuntimeContext(plugin.manifest.id);
      const ready = ucfg.enabled && plugin.isReady(ctx);
      const authState = ready ? plugin.getAuthState(ctx) : "unconfigured";

      const fieldValues: Record<string, MaskedPluginFieldValue> = {};
      for (const field of plugin.manifest.configFields || []) {
        const raw = ucfg.settings[field.key] ?? "";
        const hasValue = Boolean(raw.trim());
        fieldValues[field.key] = {
          key: field.key,
          hasValue,
          preview: field.type === "secret" ? maskSecretValue(raw) : raw.slice(0, 60),
          plainValue: field.type === "secret" ? undefined : raw,
        };
      }

      return {
        manifest: plugin.manifest,
        enabled: ucfg.enabled,
        ready,
        authState,
        authStateLabel: formatAuthStateLabel(authState),
        fieldValues,
      };
    });
  }
}
