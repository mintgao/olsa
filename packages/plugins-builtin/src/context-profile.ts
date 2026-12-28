import type { ContextPlugin } from "@olsa/core";

export const contextTasteProfilePlugin: ContextPlugin = {
  manifest: {
    id: "olsa.context.taste-profile",
    name: "本地偏好与会籍记忆（Markdown）",
    shortName: "个人偏好记忆",
    version: "0.2.0",
    slot: "context",
    runtime: "client",
    capabilityRole: "context",
    targetPrimitives: ["state"],
    tier: "personal_auth",
    regions: ["GLOBAL", "CN", "JP", "US", "EU"],
    authMode: "local_import",
    priority: 50,
    providesSignals: ["explicit_taste_profile", "loyalty_preferences"],
    description: "纯本地保存你的酒店会籍、餐饮雷区、步行阈值与出行习惯，Agent 在对话中学会新偏好也会自动追加保存。",
    upgradePitch: "开启后，Agent 会按你的常旅客会籍、忌口和步行节奏做个性化取舍。",
    defaultEnabled: true,
  },

  isReady(ctx) {
    return Boolean(ctx.readTasteProfile);
  },

  getAuthState(ctx) {
    const content = ctx.readTasteProfile ? ctx.readTasteProfile().trim() : "";
    return content ? "local_imported" : "unconfigured";
  },

  getContextBlock(ctx) {
    if (!ctx.readTasteProfile) return null;
    const content = ctx.readTasteProfile().trim();
    if (!content) return null;
    return {
      pluginId: "olsa.context.taste-profile",
      title: "长期个人偏好与会籍档案",
      content,
      signals: ["explicit_taste_profile", "loyalty_preferences"],
    };
  },

  appendMemory(section, note, ctx) {
    if (!ctx.appendTasteProfile) return "本地偏好存储未挂载。";
    ctx.appendTasteProfile(section, note);
    return `已写入个人偏好记忆 [${section}]：${note}`;
  },
};
