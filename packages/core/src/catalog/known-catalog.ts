import type { CapabilitySlot, IdealPillarId, RegionTag } from "../schema/domain";

export interface KnownCapabilityEntry {
  pluginId: string;
  name: string;
  slot: CapabilitySlot;
  regions: RegionTag[];
  installKind: "builtin_configure" | "community_roadmap";
  solvesSignals: string[];
  pillarId: IdealPillarId;
  gapTemplate: string;
  benefitTemplate: string;
}

/**
 * Known capability directory (built-in configurable plugins + community ecosystem targets).
 * Capability Radar queries this catalog when a turn experiences material signal degradation
 * so the agent never hallucinates nonexistent plugins and can offer exact 1-click setup.
 */
export const KNOWN_CAPABILITY_CATALOG: KnownCapabilityEntry[] = [
  {
    pluginId: "olsa.geo.amap",
    name: "高德地图 POI",
    slot: "geo",
    regions: ["CN"],
    installKind: "builtin_configure",
    solvesSignals: ["cn_verified_poi", "live_opening_hours", "local_rating", "price_tier"],
    pillarId: "pillar_1_truth",
    gapTemplate: "本次国内找店仅用到了免 Key 开源地图，缺少实时在营状态、评分与人均参考。",
    benefitTemplate: "填入高德 Web 服务 Key 后，国内找店可自动核验精确门牌、评分与营业状态，大幅减少扑空和漏店。",
  },
  {
    pluginId: "olsa.geo.google",
    name: "Google Places (New)",
    slot: "geo",
    regions: ["GLOBAL", "JP", "US", "EU"],
    installKind: "builtin_configure",
    solvesSignals: ["global_verified_poi", "live_opening_hours", "local_rating", "price_tier"],
    pillarId: "pillar_1_truth",
    gapTemplate: "本次海外找店仅用到了免 Key 开源地图，缺少实时营业时间、评价量与价位分级。",
    benefitTemplate: "接入 Google Places API Key 后，海外找店可直接核验当日开关门时间、高分门槛与价位。",
  },
  {
    pluginId: "olsa.reviews.tavily",
    name: "Tavily 深度口碑检索",
    slot: "reviews",
    regions: ["GLOBAL", "CN", "JP", "US", "EU"],
    installKind: "builtin_configure",
    solvesSignals: ["balanced_local_reviews", "wait_time_warnings", "signature_dishes"],
    pillarId: "pillar_2_decision",
    gapTemplate: "本次口碑挖掘只跑在公开轻量索引上，覆盖的近期真实评价与避雷细节较薄。",
    benefitTemplate: "启用 Tavily 深度检索后，能拉出更完整的近期食客正反两面评价、排队时长与必点/踩雷细节。",
  },
  {
    pluginId: "olsa.reviews.openrouter-web",
    name: "OpenRouter 全网口碑检索",
    slot: "reviews",
    regions: ["GLOBAL", "CN", "JP", "US", "EU"],
    installKind: "builtin_configure",
    solvesSignals: ["balanced_local_reviews", "wait_time_warnings", "signature_dishes"],
    pillarId: "pillar_2_decision",
    gapTemplate: "本次口碑检索未启用实时全网引擎，较难抓到近几个月的新店口碑与隐藏槽点。",
    benefitTemplate: "使用 OpenRouter 模型或开启 Tavily 后，会自动激活实时全网深度口碑核验（含正反评价与出处）。",
  },
  {
    pluginId: "olsa.commerce.hotel-serpapi",
    name: "SerpApi 全网酒店实价",
    slot: "commerce.hotel",
    regions: ["GLOBAL", "CN", "JP", "US", "EU"],
    installKind: "builtin_configure",
    solvesSignals: ["live_hotel_rates", "refundable_policy", "multi_ota_compare"],
    pillarId: "pillar_3_action",
    gapTemplate: "本次酒店比价未能直出结构化实时总价，只提供了带日期直达验价链接。",
    benefitTemplate: "启用 SerpApi 或本机浏览器实时比价后，可直接同屏算出官网与各 OTA 含税总价与最低可退方案。",
  },
  {
    pluginId: "olsa.commerce.hotel-google-local",
    name: "本机实时酒店比价",
    slot: "commerce.hotel",
    regions: ["GLOBAL", "CN", "JP", "US", "EU"],
    installKind: "builtin_configure",
    solvesSignals: ["live_hotel_rates", "refundable_policy", "multi_ota_compare"],
    pillarId: "pillar_3_action",
    gapTemplate: "本次酒店比价处于纯直链兜底模式，无法自动拉出实时渠道价格对比。",
    benefitTemplate: "开启本机实时酒店比价插件后，无需额外付费 API 即可自动拉取官网与多渠道实时含税总价。",
  },
  {
    pluginId: "olsa.context.social-import",
    name: "个人社媒兴趣导入",
    slot: "context",
    regions: ["GLOBAL", "CN", "JP", "US", "EU"],
    installKind: "builtin_configure",
    solvesSignals: ["social_taste_history"],
    pillarId: "pillar_2_decision",
    gapTemplate: "我还不太了解你平时的审美和收藏习惯，本次只能按通用大众口味排序。",
    benefitTemplate: "把你在小红书 / 抖音 / TikTok / 地图里的收藏清单粘贴到本地导入插件（纯本地不上传），下次推店会自动贴合你的真实品味。",
  },
  {
    pluginId: "community.commerce.hotel-member-session",
    name: "酒店常旅客 / OTA 登录态插件（社区方向）",
    slot: "commerce.hotel",
    regions: ["GLOBAL", "CN", "JP", "US", "EU"],
    installKind: "community_roadmap",
    solvesSignals: ["member_logged_in_price"],
    pillarId: "pillar_1_truth",
    gapTemplate: "本次酒店报价全部来自公开游客价，暂未计入你已登录的酒店会籍价、定向券或 OTA 会员折扣。",
    benefitTemplate: "接入带本机登录态的 OTA / 酒店集团会话插件后，比价可直接覆盖会员专享价与积分/含早权益总账。",
  },
];
