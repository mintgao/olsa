import type { ContextPlugin } from "@olsa/core";

function distillSocialSignals(sourceLabel: string, rawText: string, vibeTags: string): string {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 60);

  const parts: string[] = [];
  if (sourceLabel) parts.push(`- 兴趣来源平台：${sourceLabel}`);
  if (vibeTags.trim()) parts.push(`- 提炼出的空间/口味关键词：${vibeTags.trim()}`);
  if (lines.length > 0) {
    parts.push(
      `- 用户近期点赞/收藏样本（共 ${lines.length} 条，请优先贴合以下审美气质、街区偏好与消费层次推荐，但不要机械照搬已去过的旧店）：\n` +
        lines.map((l) => `  - ${l.slice(0, 140)}`).join("\n")
    );
  }
  return parts.join("\n");
}

export const contextSocialImportPlugin: ContextPlugin = {
  manifest: {
    id: "olsa.context.social-import",
    name: "个人社媒兴趣导入（小红书 / 抖音 / TikTok / 地图收藏）",
    shortName: "社媒兴趣导入",
    version: "0.2.0",
    slot: "context",
    runtime: "client",
    capabilityRole: "context",
    targetPrimitives: ["state"],
    tier: "personal_auth",
    regions: ["GLOBAL", "CN", "JP", "US", "EU"],
    authMode: "local_import",
    priority: 65,
    providesSignals: ["social_taste_history"],
    description: "把你在小红书、抖音、TikTok 或 Google Maps 收藏夹里喜欢的探店笔记/清单粘贴到本机（绝不上传云端），让 OLSA 真正懂你的审美与氛围偏好。",
    upgradePitch: "导入你的小红书 / 抖音 / TikTok 收藏清单后，推荐排序与空间氛围会从「大众精选」升级为「懂你的个人品味」。",
    configFields: [
      {
        key: "platforms",
        label: "主要兴趣来源",
        type: "select",
        options: [
          { value: "小红书 / 抖音", label: "小红书 / 抖音" },
          { value: "TikTok / Instagram", label: "TikTok / Instagram" },
          { value: "Google Maps / Apple Maps 收藏夹", label: "Google / Apple Maps 收藏夹" },
          { value: "多平台混合", label: "多平台混合" },
        ],
      },
      {
        key: "vibeTags",
        label: "你喜欢的氛围关键词（可选）",
        type: "text",
        placeholder: "例如：安静自然酒、昏暗木质吧台、社区老店、设计感精品酒店、不排长队",
      },
      {
        key: "rawNotes",
        label: "粘贴你收藏的店铺清单 / 笔记标题 / 喜欢去的地方",
        type: "textarea",
        required: true,
        placeholder: "每行一条即可，例如：\n- 上海武康路/乌鲁木齐中路小酒馆，喜欢微醺但能聊天\n- 东京中目黑独立手冲咖啡\n- 酒店偏好安缦/素凯泰/柏悦这种克制设计感，反感浮夸金碧辉煌",
        helpText: "纯本地保存在 .data/olsa-config.json，不会同步到任何云端服务。",
      },
    ],
    defaultEnabled: true,
  },

  isReady(ctx) {
    return Boolean(ctx.settings.rawNotes?.trim() || ctx.settings.vibeTags?.trim());
  },

  getAuthState(ctx) {
    return this.isReady(ctx) ? "local_imported" : "unconfigured";
  },

  getContextBlock(ctx) {
    const rawNotes = ctx.settings.rawNotes?.trim() || "";
    const vibeTags = ctx.settings.vibeTags?.trim() || "";
    if (!rawNotes && !vibeTags) return null;

    const platforms = ctx.settings.platforms?.trim() || "多平台收藏";
    const content = distillSocialSignals(platforms, rawNotes, vibeTags);
    return {
      pluginId: "olsa.context.social-import",
      title: "个人社媒兴趣与收藏品味信号（本地私域）",
      content,
      signals: ["social_taste_history"],
    };
  },
};
