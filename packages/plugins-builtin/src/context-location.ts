import type { ContextPlugin } from "@olsa/core";

/**
 * Client-runtime Location Sensor Plugin (GPS).
 * Runs in the host client (browser/mobile geolocation) and feeds exact_gps
 * LocationAnchor into State when enabled by the user.
 */
export const contextLocationGpsPlugin: ContextPlugin = {
  manifest: {
    id: "olsa.context.location.gps",
    name: "端侧实时 GPS 定位",
    shortName: "实时 GPS",
    version: "0.2.0",
    slot: "context",
    runtime: "client",
    capabilityRole: "context",
    targetPrimitives: ["state"],
    tier: "personal_auth",
    regions: ["GLOBAL", "CN", "JP", "US", "EU"],
    authMode: "device_permission",
    priority: 60,
    providesSignals: ["exact_gps_anchor", "live_walking_distance"],
    description:
      "调用浏览器/手机端侧 GPS 获取米级实时坐标，注入 State.LocationAnchor；关闭后不再触发设备定位权限，自动降级至手动商圈锚定。",
    upgradePitch:
      "开启端侧实时 GPS 插件后，问“现在附近 500 米吃什么”可直接按当前米级位置检索并算精确步行时间，不再多问一轮你在哪。",
    defaultEnabled: true,
  },

  isReady(ctx) {
    return Boolean(ctx.anchor && ctx.anchor.source === "gps");
  },

  getAuthState(ctx) {
    return ctx.anchor && ctx.anchor.source === "gps"
      ? "device_granted"
      : "unconfigured";
  },

  getContextBlock(ctx) {
    if (!ctx.anchor || ctx.anchor.source !== "gps") return null;
    return {
      pluginId: "olsa.context.location.gps",
      title: "端侧实时 GPS 位置锚点（米级精度）",
      content: `当前实时定位：${ctx.anchor.label}（${ctx.anchor.lat.toFixed(
        5
      )}, ${ctx.anchor.lng.toFixed(5)}）`,
      signals: ["exact_gps_anchor", "live_walking_distance"],
    };
  },
};

/**
 * Client-runtime Manual District/City Anchor Plugin (Zero-Permission Fallback).
 */
export const contextLocationManualPlugin: ContextPlugin = {
  manifest: {
    id: "olsa.context.location.manual",
    name: "手动商圈 / 城市锚点（兜底）",
    shortName: "手动锚点",
    version: "0.2.0",
    slot: "context",
    runtime: "client",
    capabilityRole: "context",
    targetPrimitives: ["state"],
    tier: "fallback",
    regions: ["GLOBAL", "CN", "JP", "US", "EU"],
    authMode: "zero_key",
    priority: 20,
    providesSignals: ["manual_anchor"],
    description:
      "零权限兜底位置插件：手动输入任意城市或商圈作为规划锚点，适合在家提前做异地攻略或关闭 GPS 时使用。",
    upgradePitch: "始终免授权可用，作为 GPS 关闭或异地规划时的基础位置锚点。",
    defaultEnabled: true,
  },

  isReady() {
    return true;
  },

  getAuthState() {
    return "zero_key";
  },

  getContextBlock(ctx) {
    if (!ctx.anchor || ctx.anchor.source !== "manual") return null;
    return {
      pluginId: "olsa.context.location.manual",
      title: "手动规划位置锚点（商圈/城市级）",
      content: `手动锚定位置：${ctx.anchor.label}（${ctx.anchor.lat.toFixed(
        5
      )}, ${ctx.anchor.lng.toFixed(5)}）`,
      signals: ["manual_anchor"],
    };
  },
};
