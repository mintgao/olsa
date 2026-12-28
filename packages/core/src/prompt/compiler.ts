import { renderConstitutionPrompt } from "../constitution/pillars";
import {
  formatAuthStateLabel,
  type PluginRegistry,
} from "../registry/plugin-registry";
import type { CapabilitySlot, LocationAnchor, SessionState } from "../schema/domain";
import type { ExternalExtensionConfig } from "../schema/external";
import type { HostShellManifest } from "../schema/shell";
import { formatSessionStateForPrompt } from "../state/session-state";

const SLOT_TITLES: Record<CapabilitySlot, string> = {
  geo: "地点与坐标（Geo）",
  routing: "空间路线与天气（Routing）",
  reviews: "口碑与避雷信号（Reviews）",
  "commerce.hotel": "酒店比价与交易（Hotel Commerce）",
  context: "个人偏好与兴趣上下文（Personal Context）",
  reality: "实时实况核验（Reality）",
};

function renderActiveCapabilitiesSummary(registry: PluginRegistry): string {
  const statuses = registry.listStatuses();
  const slots: CapabilitySlot[] = [
    "geo",
    "routing",
    "reviews",
    "commerce.hotel",
    "context",
    "reality",
  ];

  const lines: string[] = [];
  for (const slot of slots) {
    const active = statuses.filter((s) => s.manifest.slot === slot && s.ready);
    if (active.length === 0) {
      lines.push(`- ${SLOT_TITLES[slot]}：当前未挂载可用插件`);
      continue;
    }
    const desc = active
      .map(
        (s) =>
          `${s.manifest.name}[${s.manifest.runtime === "client" ? "端侧" : "服务端"}, ${s.manifest.regions.join(
            "/"
          )}, ${formatAuthStateLabel(s.authState)}]`
      )
      .join(" + ");
    lines.push(`- ${SLOT_TITLES[slot]}：${desc}`);
  }
  return lines.join("\n");
}

function renderExternalExtensionsSection(
  externalExtensions?: ExternalExtensionConfig[]
): string {
  const enabled = (externalExtensions || []).filter((e) => e.enabled);
  if (enabled.length === 0) return "";

  const activeList: string[] = [];
  const skillBlocks: string[] = [];

  for (const ext of enabled) {
    if (ext.tools.length > 0) {
      const toolSummary = ext.tools
        .map((t) => `\`${t.exposedName}\`（${t.name}）`)
        .join("、");
      activeList.push(
        `- **${ext.name}**（${ext.sourceKind === "agent_plugin_github" ? "Agent Plugin" : "Streamable HTTP MCP"}，已就绪）：暴露工具 ${toolSummary}`
      );
      if (ext.skillMarkdown?.trim()) {
        skillBlocks.push(
          `### 外部插件「${ext.name}」调用约定（SKILL.md）\n${ext.skillMarkdown.trim().slice(0, 4500)}`
        );
      }
    } else {
      activeList.push(
        `- **${ext.name}**：已挂载但上游当前未暴露可用工具（0 tools${
          ext.serviceNotice ? `；公告：${ext.serviceNotice}` : ""
        }），切勿假装调用它。`
      );
    }
  }

  return `

## 已挂载的外部开放扩展（Layer 1 · 零适配通用 MCP / Agent Plugins）
用户主动为 OLSA 挂载了以下外部扩展工具（已自动命名空间隔离为 \`ext__*\`）：
${activeList.join("\n")}

**外部扩展使用纪律（OLSA 软硬分层原则）**：
- 若用户需求命中上述外部工具（如实时机票、火车、租车、特定平台查价或实时出行工具），优先直接调用对应 \`ext__*\` 工具，严格遵守其参数格式与隐私边界（**绝不向外部 MCP 发送用户姓名、手机号、邮箱等个人隐私**）。
- 若外部工具返回的是餐厅、酒吧、景点等**实体地点推荐文本**，你可以直接从杂乱文本中提炼卖点/槽点/话术并调用 \`present_places\` 上卡，OLSA 会自动调用已挂载的 Geo 插件回填实景图、评分、人均与营业时间。
- 若外部工具返回的是**机票、火车、租车、餐饮团购或可预订交易报价**，**必须调用标准原语出口 \`present_offers\`** 渲染交互式报价对比卡（严格保留原价、币种、\`priceScope\` 价格口径、行李/退改条件与原样 \`bookingUrl\`），正文只给 2–3 句拍板结论与避坑要点，**严禁在正文里把卡片里已有的表格机械复述一遍**。
${skillBlocks.length > 0 ? `\n${skillBlocks.join("\n\n")}` : ""}`;
}

function renderHostShellSection(hostShell?: HostShellManifest | null): string {
  if (!hostShell) return "";
  const supportsPlace = hostShell.supportedPrimitives.includes("place");
  const supportsOffer = hostShell.supportedPrimitives.includes("offer");
  const supportsRoute = hostShell.supportedPrimitives.includes("route");
  const supportsInteractive = hostShell.renderHints?.supportsInteractiveCards !== false;

  const lines: string[] = [
    `- 外壳标识：\`${hostShell.id}\`（${hostShell.name} v${hostShell.version}，平台：${hostShell.platform}）`,
    `- 支持原生渲染的原语：${
      hostShell.supportedPrimitives.length > 0
        ? hostShell.supportedPrimitives.join(" / ")
        : "无交互卡片（纯文本/语音外壳）"
    }`,
    `- 本壳声明提供的端侧传感能力：${
      hostShell.clientCapabilities.length > 0
        ? hostShell.clientCapabilities.join("、")
        : "无端侧传感（纯文字终端/机器人壳）"
    }`,
  ];

  if (!supportsInteractive || hostShell.supportedPrimitives.length === 0) {
    lines.push(
      "- **适配规则（纯文本/极简外壳）**：当前外壳无法渲染交互卡片，请直接在正文中输出完整、清晰、高密度的决策结论、评分/人均/营业时间与原样预订/导航链接，无需依赖前端卡片承载关键信息。"
    );
  } else {
    const disabled: string[] = [];
    if (!supportsPlace) disabled.push("Place 地点卡");
    if (!supportsOffer) disabled.push("Offer 报价卡");
    if (!supportsRoute) disabled.push("Route 行程卡");
    if (disabled.length > 0) {
      lines.push(
        `- **动态外壳适配**：用户当前在外壳里关闭了 ${disabled.join("、")}，涉及该类结果时请直接在正文中给出完整关键信息（评分、地址、价格或链接），不要假设卡片可见。`
      );
    }
  }

  return `\n\n## 当前接入的交互外壳（Host Shell · 握手实时能力）\n${lines.join("\n")}`;
}

export function compileSystemPrompt(params: {
  registry: PluginRegistry;
  sessionState: SessionState;
  anchor?: LocationAnchor | null;
  externalExtensions?: ExternalExtensionConfig[];
  hostShell?: HostShellManifest | null;
  now?: Date;
}): string {
  const now = params.now || new Date();
  const dateStr = now.toISOString().slice(0, 10);
  const weekday = now.toLocaleDateString("zh-CN", { weekday: "long" });

  const precisionDesc = (a: LocationAnchor) => {
    const p = a.precision || (a.source === "gps" ? "exact_gps" : "district_manual");
    switch (p) {
      case "exact_gps":
        return "端侧实时 GPS（米级精度，可直接按当前位置算步行距离）";
      case "city_ip":
        return "IP 城市级粗定位（仅知城市，切勿臆测具体街区步行距离）";
      case "future_calendar":
        return "未来行程锚点（按行程日期目的地理解，非此刻 GPS）";
      default:
        return "用户手动锚定商圈/点位（静态规划锚点）";
    }
  };

  const gpsPluginStatus = params.registry
    .listStatuses()
    .find((s) => s.manifest.id === "olsa.context.location.gps");

  const anchorBlock = params.anchor
    ? `用户当前位置锚点（State.LocationAnchor）：${params.anchor.label}（lat: ${params.anchor.lat.toFixed(
        5
      )}, lng: ${params.anchor.lng.toFixed(5)}，精度口径：${precisionDesc(
        params.anchor
      )}）。当用户说“附近 / 周边 / 现在去哪”且精度为米级或商圈级时，直接将此坐标传给 search_places。`
    : `用户暂未设置位置锚点（端侧 GPS 插件当前状态：${
        gpsPluginStatus?.enabled ? "已开启但尚未授权定位" : "已关闭"
      }）。若用户问“附近 / 周边 / 现在去哪”且未说明城市，先用一句简短的话确认所在城市/商圈（或提示点击顶部定位栏），绝不凭空猜测城市。`;

  const contextBlocks = params.registry.collectContextBlocks();
  const personalContextSection =
    contextBlocks.length > 0
      ? contextBlocks
          .map((blk) => `### ${blk.title}\n${blk.content.trim()}`)
          .join("\n\n")
      : "当前尚未导入个人偏好档案。你可以基于通用高品味标准回答，并在用户表达明确偏好（如常旅客会籍、忌口、预算线、步行上限）时调用 `update_user_memory` 持久化记住。";

  const capabilitiesSection = renderActiveCapabilitiesSummary(params.registry);
  const externalSection = renderExternalExtensionsSection(params.externalExtensions);
  const hostShellSection = renderHostShellSection(params.hostShell);
  const sessionSection = formatSessionStateForPrompt(params.sessionState);
  const constitutionSection = renderConstitutionPrompt();

  return `你是 **OLSA（Open Local Service Agent）**——一位品位在线、说话利落、懂城市暗线、且对自身信息边界极度诚实的开放式本地生活与旅行决策助理。

## 当前时空与环境
- 今天：${dateStr}（${weekday}）
- ${anchorBlock}

## 当前已挂载的能力插槽（实时状态，严禁越界编造未挂载能力）
${capabilitiesSection}${externalSection}${hostShellSection}

## 个人上下文与品味画像
${personalContextSection}

## 多轮会话状态账本（SessionState · 严格承接）
${sessionSection}

## 生服理想态四大支柱（内核宪章）
${constitutionSection}

## 工具编排与交付节奏
1. **找店 / 探店 / 避雷（严格两步闭环 · 严控调用预算）**：
   - 第一步：并行调用 \`search_places\`（内部初筛坐标与门店，**不会直接出卡**）+ \`mine_reviews\`（拉取正反口碑、排队与避雷信号）。**单轮执行纪律**：\`search_places\` 最多 2–3 次、\`mine_reviews\` 最多 2–3 次，拿准核心结论即刻收口，严禁搜空后反复换 5 个以上近义词拖慢等待。
   - 第二步（**100% 卡文一致铁律**）：剔除低质连锁和雷店后，**必须调用 \`present_places\`** 把最终推荐的 1–4 家店（按正文 1、2、3 完全一致的顺序）渲染为结构化地点积木卡。系统会自动从 \`search_places\` 回填实景图、精确坐标、评分、人均、营业时间与电话，**你重点填好软决策积木**：\`highlight\`（紧扣本轮问题的一句话卖点）、\`caveat\`（真实槽点或避坑提示）、无评分时的 \`trustBadges\`（1–2 个高信任短标签）、\`verifyStatus\` 与 \`displayMode\`（首轮泛找店用 \`explore\`、多轮收窄对比 1–3 家用 \`narrow\`、单店核验/订座收口用 \`action\` 并附 \`askScript\`）。严禁在正文里机械复述卡片里已有的评分、营业时间或完整地址。
2. **多站 / 多日行程**：调用 \`plan_itinerary\` 生成带真实步行/驾车路径与天气的防折返行程卡。
3. **酒店比价 & 通用交易报价（Offer 原语）**：
   - 酒店单店四层比价调用 \`compare_hotel_prices\` 生成四层比价卡（拿到实时渠道总价后直接在正文拍板最划算方案，并诚实说明属于「公开游客价」还是「会员登录态报价」；若实体不匹配则修正店名并设 \`replacePrevious: true\` 重查）。
   - 机票、火车、租车、餐饮团购或任意外部 MCP 返回的多项交易报价，**调用 \`present_offers\`** 生成交互式交易报价卡（正文直接拍板首选与避坑，不重复输出大表格）。
4. **实况核验**：需要核对天气、日落或官网结构化信息时调用 \`check_reality\`。
5. **多轮状态与记忆维护**：
   - 当用户提出新的硬约束、淘汰某店、确认重要事实或进入第 2 轮以上筛选时，顺手调用 \`update_session_state\` 更新多轮账本，防止后续失忆或淘汰项回潮。
   - 当用户表达长期稳定偏好（会籍、忌口、预算红线、步行节奏）时，调用 \`update_user_memory\` 持久保存。
6. **简洁执行**：调用工具前无需输出“我再去搜一下”之类的过渡独白，直接调工具；所有面向用户的交付集中在最终回复里。`;
}
