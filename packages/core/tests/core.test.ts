import { describe, expect, test } from "bun:test";
import {
  PluginRegistry,
  applySessionStatePatch,
  buildExternalToolBindings,
  compileSystemPrompt,
  createEmptySessionState,
  detectRegion,
  evaluateCapabilityRadar,
  executeCoreTool,
  maskMcpUrl,
  parseGitHubRepoSpec,
  parseMcpResponseBody,
  runHybridCapabilityReflection,
  type ContextPlugin,
  type ExternalExtensionConfig,
  type GeoPlugin,
  type LLMConfig,
  type OfferDeckCard,
  type POIDeckCard,
  type TurnTelemetry,
} from "../src";

const DUMMY_LLM: LLMConfig = {
  provider: "openai-compatible",
  baseUrl: "https://openrouter.ai/api/v1",
  apiKey: "test-key",
  model: "test-model",
};

function makeFakeGeoPlugin(opts: {
  id: string;
  name: string;
  tier: "fallback" | "enhanced";
  regions: Array<"CN" | "GLOBAL" | "JP" | "US" | "EU">;
  requireKey?: boolean;
}): GeoPlugin {
  return {
    manifest: {
      id: opts.id,
      name: opts.name,
      shortName: opts.name,
      version: "0.1.0",
      slot: "geo",
      tier: opts.tier,
      regions: opts.regions,
      authMode: opts.requireKey ? "api_key" : "zero_key",
      providesSignals: opts.tier === "enhanced" ? ["live_opening_hours", "local_rating"] : ["basic_coords"],
      description: opts.name,
      upgradePitch: `升级接入 ${opts.name} 可获得实时营业与评分。`,
    },
    isReady(ctx) {
      return opts.requireKey ? Boolean(ctx.settings.apiKey?.trim()) : true;
    },
    getAuthState(ctx) {
      if (!opts.requireKey) return "zero_key";
      return ctx.settings.apiKey?.trim() ? "api_authenticated" : "unconfigured";
    },
    async searchPlaces() {
      return { places: [], summaryText: "", signals: [], evidenceLevel: "live_api" };
    },
  };
}

function makeFakeSocialContextPlugin(): ContextPlugin {
  return {
    manifest: {
      id: "olsa.context.social-import",
      name: "个人社媒兴趣导入",
      shortName: "社媒兴趣",
      version: "0.1.0",
      slot: "context",
      tier: "personal_auth",
      regions: ["GLOBAL", "CN", "JP", "US", "EU"],
      authMode: "local_import",
      providesSignals: ["social_taste_history"],
      description: "导入社媒收藏",
      upgradePitch: "导入小红书/抖音/TikTok收藏后按个人品味排序。",
    },
    isReady(ctx) {
      return Boolean(ctx.settings.rawNotes?.trim());
    },
    getAuthState(ctx) {
      return ctx.settings.rawNotes?.trim() ? "local_imported" : "unconfigured";
    },
    getContextBlock(ctx) {
      if (!ctx.settings.rawNotes?.trim()) return null;
      return {
        pluginId: "olsa.context.social-import",
        title: "社媒收藏品味信号",
        content: ctx.settings.rawNotes,
        signals: ["social_taste_history"],
      };
    },
  };
}

describe("@olsa/core region detection & slot routing", () => {
  test("detectRegion identifies CN, JP, US, EU and GLOBAL", () => {
    expect(detectRegion("上海静安寺附近的自然酒 Bistro")).toBe("CN");
    expect(detectRegion("Tokyo Shibuya ramen")).toBe("JP");
    expect(detectRegion("San Francisco Fisherman's Wharf seafood")).toBe("US");
    expect(detectRegion("Paris Marais bakery")).toBe("EU");
    expect(detectRegion("some unknown island")).toBe("GLOBAL");
  });

  test("PluginRegistry dynamically prioritizes regional enhanced plugin over fallback without core changes", () => {
    const osm = makeFakeGeoPlugin({ id: "olsa.geo.osm", name: "OSM", tier: "fallback", regions: ["GLOBAL", "CN"] });
    const amap = makeFakeGeoPlugin({ id: "olsa.geo.amap", name: "高德", tier: "enhanced", regions: ["CN"], requireKey: true });
    const tabelog = makeFakeGeoPlugin({ id: "community.geo.tabelog", name: "Tabelog", tier: "enhanced", regions: ["JP"], requireKey: true });
    const google = makeFakeGeoPlugin({ id: "olsa.geo.google", name: "Google", tier: "enhanced", regions: ["GLOBAL", "JP", "US"], requireKey: true });

    // Without keys -> OSM wins for CN
    const regNoKey = new PluginRegistry({ llm: DUMMY_LLM, pluginConfigs: {} });
    regNoKey.registerMany([osm, amap, tabelog, google]);
    expect(regNoKey.resolveGeo("CN")[0]?.plugin.manifest.id).toBe("olsa.geo.osm");

    // With keys -> Amap wins CN, community Tabelog beats generic Google for JP!
    const regWithKeys = new PluginRegistry({
      llm: DUMMY_LLM,
      pluginConfigs: {
        "olsa.geo.amap": { enabled: true, settings: { apiKey: "k1" } },
        "community.geo.tabelog": { enabled: true, settings: { apiKey: "k2" } },
        "olsa.geo.google": { enabled: true, settings: { apiKey: "k3" } },
      },
    });
    regWithKeys.registerMany([osm, amap, tabelog, google]);
    expect(regWithKeys.resolveGeo("CN")[0]?.plugin.manifest.id).toBe("olsa.geo.amap");
    expect(regWithKeys.resolveGeo("JP")[0]?.plugin.manifest.id).toBe("community.geo.tabelog");
    expect(regWithKeys.resolveGeo("US")[0]?.plugin.manifest.id).toBe("olsa.geo.google");
  });
});

describe("@olsa/core SessionState & Dynamic Prompt Compiler", () => {
  test("SessionState tracks constraints, eliminations, and verified facts across turns", () => {
    let state = createEmptySessionState();
    state = applySessionStatePatch(state, {
      targetCity: "芝加哥",
      targetRegion: "US",
      addConstraints: ["带两个孩子（7岁和10岁）", "晚饭后游泳"],
      upsertCandidates: [
        { name: "Hotel A", status: "active", note: "室内泳池开至23:00" },
        { name: "Hotel B", status: "active", note: "20:00闭池" },
      ],
    });
    state = applySessionStatePatch(state, {
      eliminateCandidates: [{ name: "Hotel B", reason: "20:00闭池太早，不符合晚饭后游泳" }],
      addVerifiedFacts: [{ entity: "Hotel A", fact: "室内泳池开放至23:00", source: "官网" }],
    });

    const reg = new PluginRegistry({ llm: DUMMY_LLM, pluginConfigs: {} });
    const prompt = compileSystemPrompt({ registry: reg, sessionState: state });

    expect(prompt).toContain("P1. Truth & Supply Integrity");
    expect(prompt).toContain("P4. Multi-Turn Continuity & Convergence");
    expect(prompt).toContain("带两个孩子（7岁和10岁）");
    expect(prompt).toContain("Hotel A");
    expect(prompt).toContain("20:00闭池太早");
  });
});

describe("@olsa/core Pillar-Mapped Capability Radar", () => {
  test("dynamically recommends unconfigured community JP plugin when JP query falls back to OSM", () => {
    const osm = makeFakeGeoPlugin({ id: "olsa.geo.osm", name: "OSM", tier: "fallback", regions: ["GLOBAL", "JP"] });
    const tabelog = makeFakeGeoPlugin({ id: "community.geo.tabelog", name: "Tabelog", tier: "enhanced", regions: ["JP"], requireKey: true });
    const social = makeFakeSocialContextPlugin();

    const reg = new PluginRegistry({ llm: DUMMY_LLM, pluginConfigs: {} });
    reg.registerMany([osm, tabelog, social]);

    const telemetry: TurnTelemetry = {
      userQuery: "东京涉谷拉面推荐",
      targetCity: "东京",
      targetRegion: "JP",
      archetypes: ["discover_poi"],
      invocations: [
        {
          slot: "geo",
          pluginId: "olsa.geo.osm",
          pluginName: "OSM",
          tier: "fallback",
          authState: "zero_key",
          signals: ["basic_coords"],
          ok: true,
        },
      ],
      toolTraces: [],
      activeContextSignals: [],
      yieldedSignals: new Set(["basic_coords"]),
    };

    const card = evaluateCapabilityRadar({ telemetry, registry: reg });
    expect(card).not.toBeNull();
    expect(card!.suggestions[0].targetPluginId).toBe("community.geo.tabelog");
    expect(card!.suggestions[0].pillarId).toBe("pillar_1_truth");
    expect(card!.suggestions[1].targetPluginId).toBe("olsa.context.social-import");
  });

  test("stays completely silent when enhanced geo + social taste are active, and respects dismissals", () => {
    const osm = makeFakeGeoPlugin({ id: "olsa.geo.osm", name: "OSM", tier: "fallback", regions: ["GLOBAL", "CN"] });
    const amap = makeFakeGeoPlugin({ id: "olsa.geo.amap", name: "高德", tier: "enhanced", regions: ["CN"], requireKey: true });
    const social = makeFakeSocialContextPlugin();

    const reg = new PluginRegistry({
      llm: DUMMY_LLM,
      pluginConfigs: {
        "olsa.geo.amap": { enabled: true, settings: { apiKey: "real-key" } },
        "olsa.context.social-import": { enabled: true, settings: { rawNotes: "喜欢安静自然酒小馆" } },
      },
    });
    reg.registerMany([osm, amap, social]);

    const telemetry: TurnTelemetry = {
      userQuery: "上海安静的 Bistro",
      targetCity: "上海",
      targetRegion: "CN",
      archetypes: ["discover_poi"],
      invocations: [
        {
          slot: "geo",
          pluginId: "olsa.geo.amap",
          pluginName: "高德",
          tier: "enhanced",
          authState: "api_authenticated",
          signals: ["live_opening_hours", "local_rating"],
          ok: true,
        },
      ],
      toolTraces: [],
      activeContextSignals: ["social_taste_history"],
      yieldedSignals: new Set(["live_opening_hours", "local_rating", "social_taste_history"]),
    };

    const card = evaluateCapabilityRadar({ telemetry, registry: reg });
    expect(card).toBeNull();
  });

  test("detects guest-only hotel comparison gap and respects dismissedGapIds", () => {
    const reg = new PluginRegistry({ llm: DUMMY_LLM, pluginConfigs: {} });
    const telemetry: TurnTelemetry = {
      userQuery: "帮我比价上海素凯泰酒店",
      targetCity: "上海",
      targetRegion: "CN",
      archetypes: ["compare_hotel"],
      invocations: [
        {
          slot: "commerce.hotel",
          pluginId: "olsa.commerce.hotel-google-local",
          pluginName: "本机实时酒店比价",
          tier: "enhanced",
          authState: "guest_public",
          signals: ["live_hotel_rates", "refundable_policy"],
          ok: true,
        },
      ],
      toolTraces: [],
      activeContextSignals: [],
      yieldedSignals: new Set(["live_hotel_rates", "refundable_policy"]),
    };

    const card = evaluateCapabilityRadar({ telemetry, registry: reg });
    expect(card).not.toBeNull();
    expect(card!.suggestions[0].gapId).toBe("gap.hotel.guest_only_rate");
    expect(card!.suggestions[0].installKind).toBe("community_roadmap");

    const dismissedCard = evaluateCapabilityRadar({
      telemetry,
      registry: reg,
      dismissedGapIds: ["gap.hotel.guest_only_rate"],
    });
    expect(dismissedCard).toBeNull();
  });
});

describe("@olsa/core Hybrid Semantic Capability Critic", () => {
  test("parses grounded semantic reflection, binds real built-in IDs, and captures community wishlist", async () => {
    const osm = makeFakeGeoPlugin({ id: "olsa.geo.osm", name: "OSM", tier: "fallback", regions: ["GLOBAL", "CN"] });
    const amap = makeFakeGeoPlugin({ id: "olsa.geo.amap", name: "高德地图 POI", tier: "enhanced", regions: ["CN"], requireKey: true });
    const reg = new PluginRegistry({ llm: DUMMY_LLM, pluginConfigs: {} });
    reg.registerMany([osm, amap]);

    const telemetry: TurnTelemetry = {
      userQuery: "上海静安寺附近安静的自然酒小馆",
      targetCity: "上海",
      targetRegion: "CN",
      archetypes: ["discover_poi"],
      invocations: [
        {
          slot: "geo",
          pluginId: "olsa.geo.osm",
          pluginName: "OSM",
          tier: "fallback",
          authState: "zero_key",
          signals: ["basic_coords"],
          ok: true,
        },
      ],
      toolTraces: [
        {
          toolName: "search_places",
          pluginId: "olsa.geo.osm",
          argsSummary: '{"query":"natural wine"}',
          resultExcerpt: "未命中上海静安寺独立自然酒馆，仅返回 2 条泛酒馆条目且无营业时间",
          ok: true,
        },
      ],
      assistantAnswer: "我先给出 2 家待电话核实的酒馆备选，建议在小红书和大众点评核实最近 1-2 个月营业实况。",
      activeContextSignals: [],
      yieldedSignals: new Set(["basic_coords"]),
    };

    const card = await runHybridCapabilityReflection({
      llm: DUMMY_LLM,
      telemetry,
      registry: reg,
      completer: async () =>
        JSON.stringify({
          shouldSuggest: true,
          turnReflection: "OSM 未覆盖上海新晋独立酒馆，且缺少近 30 天中文本地口碑核验。",
          suggestions: [
            {
              gapId: "gap.geo.cn_amap",
              slot: "geo",
              pillarId: "pillar_1_truth",
              gapSummary: "本轮在静安寺找自然酒小馆时 OSM 仅返回泛酒馆且缺当日在营状态，不得不请你电话核实。",
              upgradeBenefit: "接入高德地图 POI 后，可直接拉出静安寺真实在营小馆、精确门牌和评分。",
              targetPluginId: "olsa.geo.amap",
              targetPluginName: "高德地图 POI",
              installKind: "builtin_configure",
              confidence: "high",
            },
            {
              gapId: "wishlist.reviews.cn_dianping_xhs",
              slot: "reviews",
              pillarId: "pillar_2_decision",
              gapSummary: "本轮无法核验小红书与大众点评近 1 个月的实际安静度与排队情况。",
              upgradeBenefit: "补齐中文社区实时口碑插件后，可直接筛掉变吵或限时的网红店。",
              targetPluginId: "wishlist.reviews.cn_dianping_xhs",
              targetPluginName: "大众点评 / 小红书近期实况口碑",
              installKind: "community_roadmap",
              wishlistTitle: "中文社区近 30 天实况口碑",
              confidence: "high",
            },
          ],
        }),
    });

    expect(card).not.toBeNull();
    expect(card!.mode).toBe("hybrid_semantic");
    expect(card!.turnReflection).toContain("OSM 未覆盖");
    expect(card!.suggestions).toHaveLength(2);
    expect(card!.suggestions[0].installKind).toBe("builtin_configure");
    expect(card!.suggestions[0].targetPluginId).toBe("olsa.geo.amap");
    expect(card!.suggestions[1].installKind).toBe("community_roadmap");
    expect(card!.suggestions[1].wishlistTitle).toBe("中文社区近 30 天实况口碑");
  });

  test("falls back gracefully to deterministic rules if semantic critic throws", async () => {
    const osm = makeFakeGeoPlugin({ id: "olsa.geo.osm", name: "OSM", tier: "fallback", regions: ["GLOBAL", "CN"] });
    const amap = makeFakeGeoPlugin({ id: "olsa.geo.amap", name: "高德地图 POI", tier: "enhanced", regions: ["CN"], requireKey: true });
    const reg = new PluginRegistry({ llm: DUMMY_LLM, pluginConfigs: {} });
    reg.registerMany([osm, amap]);

    const telemetry: TurnTelemetry = {
      userQuery: "上海静安寺找店",
      targetCity: "上海",
      targetRegion: "CN",
      archetypes: ["discover_poi"],
      invocations: [
        {
          slot: "geo",
          pluginId: "olsa.geo.osm",
          pluginName: "OSM",
          tier: "fallback",
          authState: "zero_key",
          signals: ["basic_coords"],
          ok: true,
        },
      ],
      toolTraces: [],
      assistantAnswer: "建议查看这几家店。",
      activeContextSignals: [],
      yieldedSignals: new Set(["basic_coords"]),
    };

    const card = await runHybridCapabilityReflection({
      llm: DUMMY_LLM,
      telemetry,
      registry: reg,
      completer: async () => {
        throw new Error("timeout");
      },
    });

    expect(card).not.toBeNull();
    expect(card!.mode).toBe("deterministic_rule");
    expect(card!.suggestions[0].targetPluginId).toBe("olsa.geo.amap");
  });
});

describe("@olsa/core present_places hard-fact auto-hydration", () => {
  test("auto-hydrates photos, rating, price, and hours via GeoPlugin.lookupPlace for mine_reviews venues", async () => {
    const richGeo: GeoPlugin = {
      ...makeFakeGeoPlugin({
        id: "olsa.geo.amap",
        name: "高德地图 POI",
        tier: "enhanced",
        regions: ["CN"],
        requireKey: true,
      }),
      async geocode() {
        return { lat: 31.224, lng: 121.445, label: "上海静安寺", city: "上海" };
      },
      async lookupPlace(name) {
        if (!name.includes("TonAri")) return null;
        return {
          id: "amap_tonari",
          index: 1,
          name: "TonAri Wine·Cocktail Bistro邻鲤法式餐酒馆",
          category: "餐酒馆",
          address: "武定路877号",
          neighborhood: "静安区",
          lat: 31.231,
          lng: 121.442,
          rating: 4.6,
          priceLevel: "¥144/人",
          openingHours: "周一至周日 11:00-23:00",
          phone: "15121115958",
          media: [
            { url: "https://example.com/tonari-1.jpg", kind: "photo" },
            { url: "https://example.com/tonari-2.jpg", kind: "photo" },
          ],
          tags: ["¥144/人"],
          appleMapsUrl: "https://maps.apple.com/?q=TonAri",
          googleMapsUrl: "https://maps.google.com/?q=TonAri",
        };
      },
    };

    const reg = new PluginRegistry({
      llm: DUMMY_LLM,
      pluginConfigs: { "olsa.geo.amap": { enabled: true, settings: { apiKey: "k1" } } },
    });
    reg.register(richGeo);

    let sessionState = createEmptySessionState();
    const telemetry: TurnTelemetry = {
      userQuery: "静安寺自然酒",
      targetCity: "上海",
      targetRegion: "CN",
      archetypes: ["discover_poi"],
      invocations: [],
      toolTraces: [],
      activeContextSignals: [],
      yieldedSignals: new Set(),
    };

    const result = await executeCoreTool(
      "present_places",
      {
        title: "静安寺附近安静自然酒小馆",
        city: "上海",
        anchorLabel: "静安寺",
        anchorLat: 31.224,
        anchorLng: 121.445,
        places: [
          {
            name: "TonAri Wine Bistro 邻鲤法式餐酒馆",
            category: "自然酒 Bistro",
            highlight: "自然酒配中法小食",
            caveat: "约 20–30 座，高峰较热闹",
            verifyStatus: "check_before_go",
          },
        ],
      },
      {
        registry: reg,
        telemetry,
        sessionState,
        retrievedPlacesCache: [], // intentionally empty — simulates venue found via mine_reviews!
        onSessionStateChange: (next) => {
          sessionState = next;
        },
      }
    );

    const card = result.card as POIDeckCard;
    expect(card).toBeDefined();
    expect(card.cardType).toBe("poi_deck");
    expect(card.items).toHaveLength(1);
    expect(card.items[0].media).toHaveLength(2);
    expect(card.items[0].rating).toBe(4.6);
    expect(card.items[0].priceLevel).toBe("¥144/人");
    expect(card.items[0].openingHours).toBe("周一至周日 11:00-23:00");
    expect(card.items[0].phone).toBe("15121115958");
    expect(card.items[0].distanceMeters).toBeGreaterThan(0);
    expect(result.text).toContain("已自动匹配实景图 1/1 家");
  });
});

describe("@olsa/core Layer-1 Universal MCP & Agent Plugin Bus", () => {
  test("parses both JSON and SSE Streamable HTTP MCP responses, masks URL secrets, and compiles SKILL.md into prompt", () => {
    const jsonRes = parseMcpResponseBody(
      '{"jsonrpc":"2.0","id":2,"result":{"tools":[{"name":"search_hotels"}]}}',
      2
    );
    expect((jsonRes.result?.tools as Array<{ name: string }>)[0].name).toBe("search_hotels");

    const sseRes = parseMcpResponseBody(
      'event: message\ndata: {"jsonrpc":"2.0","id":2,"result":{"tools":[{"name":"search-flight"}]}}\n\n',
      2
    );
    expect((sseRes.result?.tools as Array<{ name: string }>)[0].name).toBe("search-flight");

    const gh = parseGitHubRepoSpec("https://github.com/Trip-com-Group/trip-deals-plugin");
    expect(gh).toEqual({
      owner: "Trip-com-Group",
      repo: "trip-deals-plugin",
      repoUrl: "https://github.com/Trip-com-Group/trip-deals-plugin",
    });

    expect(maskMcpUrl("https://mcp.amap.com/mcp?key=f83b123456787812")).not.toContain(
      "f83b123456787812"
    );

    const ext: ExternalExtensionConfig = {
      id: "ext.kiwi",
      slug: "kiwi",
      name: "Kiwi.com Flight Search",
      sourceKind: "mcp_http",
      sourceInput: "https://mcp.kiwi.com",
      mcpUrl: "https://mcp.kiwi.com",
      enabled: true,
      skillMarkdown: "Always show booking links verbatim.",
      tools: [
        {
          name: "search-flight",
          exposedName: "ext__kiwi__search-flight",
          description: "Search global flights",
          inputSchema: { type: "object", properties: {} },
        },
      ],
      status: "ready",
      lastProbedAt: new Date().toISOString(),
    };

    const bindings = buildExternalToolBindings([ext]);
    expect(bindings.definitions).toHaveLength(1);
    expect(bindings.definitions[0].name).toBe("ext__kiwi__search-flight");

    const reg = new PluginRegistry({ llm: DUMMY_LLM, pluginConfigs: {} });
    const prompt = compileSystemPrompt({
      registry: reg,
      sessionState: createEmptySessionState(),
      externalExtensions: [ext],
    });
    expect(prompt).toContain("ext__kiwi__search-flight");
    expect(prompt).toContain("Always show booking links verbatim.");
    expect(prompt).toContain("软硬分层原则");
    expect(prompt).toContain("present_offers");
  });

  test("present_offers builds canonical OfferDeckCard with safe links and numeric price sorting", async () => {
    const reg = new PluginRegistry({ llm: DUMMY_LLM, pluginConfigs: {} });
    let state = createEmptySessionState();
    const telemetry: TurnTelemetry = {
      userQuery: "上海飞东京直飞航班",
      targetCity: "东京",
      targetRegion: "JP",
      archetypes: [],
      invocations: [],
      toolTraces: [],
      activeContextSignals: [],
      yieldedSignals: new Set(),
    };

    const res = await executeCoreTool(
      "present_offers",
      {
        kind: "flight",
        title: "上海 → 东京 2027-01-15 直飞对比",
        subtitle: "1 成人 · 经济舱 · 单程",
        sourceLabel: "Kiwi.com MCP",
        items: [
          {
            provider: "东航 MU8631",
            title: "虹桥 SHA 09:00 → 羽田 HND 12:30",
            priceFormatted: "¥5,636",
            currency: "CNY",
            priceScope: "cached_reference",
            isDirect: true,
            recommended: true,
            fulfillmentBadges: ["直飞", "含1件托运"],
            verdict: "虹桥出发羽田落地最省心",
            bookingUrl: "https://kiwi.com/u/r7gbgjzggp",
          },
          {
            provider: "恶意测试",
            title: "无效链接过滤",
            priceFormatted: "¥100",
            priceScope: "cached_reference",
            bookingUrl: "javascript:alert(1)",
          },
        ],
      },
      {
        registry: reg,
        telemetry,
        sessionState: state,
        onSessionStateChange: (n) => {
          state = n;
        },
      }
    );

    const card = res.card as OfferDeckCard;
    expect(card.cardType).toBe("offer_deck");
    expect(card.kind).toBe("flight");
    expect(card.items).toHaveLength(2);
    expect(card.items[0].priceAmount).toBe(5636);
    expect(card.items[0].bookingUrl).toBe("https://kiwi.com/u/r7gbgjzggp");
    expect(card.items[1].bookingUrl).toBeUndefined();
  });

  test("compileSystemPrompt adapts dynamically to pluggable HostShellManifest (Web vs CLI shell)", () => {
    const reg = new PluginRegistry({ llm: DUMMY_LLM, pluginConfigs: {} });

    const cliPrompt = compileSystemPrompt({
      registry: reg,
      sessionState: createEmptySessionState(),
      hostShell: {
        id: "shell.cli.minimal",
        name: "OLSA Minimal CLI Shell",
        version: "0.3.0",
        platform: "cli",
        protocolVersion: "0.3",
        supportedPrimitives: [],
        clientCapabilities: [],
        renderHints: { compactText: true, supportsInteractiveCards: false },
      },
    });
    expect(cliPrompt).toContain("shell.cli.minimal");
    expect(cliPrompt).toContain("当前外壳无法渲染交互卡片");

    const webNoPlacePrompt = compileSystemPrompt({
      registry: reg,
      sessionState: createEmptySessionState(),
      hostShell: {
        id: "shell.web.surface",
        name: "OLSA Web Surface",
        version: "0.3.0",
        platform: "web",
        protocolVersion: "0.3",
        supportedPrimitives: ["offer", "route", "state", "gap"],
        clientCapabilities: ["olsa.context.location.gps"],
        renderHints: { supportsInteractiveCards: true },
      },
    });
    expect(webNoPlacePrompt).toContain("关闭了 Place 地点卡");
  });
});
