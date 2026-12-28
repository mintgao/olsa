<div align="center">

<img src="assets/olsa-logo.svg" alt="OLSA — Open Local Service Agent" width="640" />

<br />

**一个面向本地生活与旅行决策的开放式智能体框架。**  
*Not another generic chat wrapper — a domain-native intermediate abstraction layer uniting Brain, Capabilities, and Surface UI.*

<br />

[![License: MIT](https://img.shields.io/badge/License-MIT-18181B?style=flat-square&labelColor=09090B)](LICENSE)
[![Domain IR](https://img.shields.io/badge/Domain%20IR-5%20Primitives-FF4D2A?style=flat-square&labelColor=09090B)](#核心抽象5-大生服标准原语)
[![Architecture](https://img.shields.io/badge/Architecture-Windows%20%2B%20Surface-27272A?style=flat-square&labelColor=09090B)](#核心架构总览)
[![MCP](https://img.shields.io/badge/Extensions-Streamable%20HTTP%20MCP%20%26%20Agent%20Plugins-27272A?style=flat-square&labelColor=09090B)](#渐进式开放生态layer-1-零适配--layer-2-精装驱动)
[![Local-First](https://img.shields.io/badge/Privacy-Local--First-18181B?style=flat-square&labelColor=09090B)](#安全与本地优先边界)

[设计哲学](#为什么需要一个生服专用的开放框架) ·
[架构总图](#核心架构总览) ·
[5 大生服原语](#核心抽象5-大生服标准原语) ·
[软硬分层与 MCP](#渐进式开放生态layer-1-零适配--layer-2-精装驱动) ·
[服务端与端侧插件](#服务端能力与端侧宿主能力统一协议) ·
[Surface 界面插件](#surface-原子界面插件化) ·
[快速开始](#快速开始)

</div>

---

## 为什么需要一个「生服专用」的开放框架？

在通用 Agent 框架（任意聊天框 + 裸接一堆 MCP）里，大脑、工具与前端之间**唯一的共同语言只有“纯文本”**：
- **大脑**看到的是一堆杂乱的工具名，不知道自己正在操作什么类型的生服实体、处于多轮筛选的哪一步；
- **信息工具**各吐各的非标文本或私有 JSON，换一家地图、换一家 OTA 就得重写一整套胶水代码；
- **前端界面**只能把所有东西渲染成一坨 Markdown 气泡——要么放弃交互体验，要么为每个厂商写死专属卡片；
- **结果**：M 个大模型脑子 × N 个数据源 × K 套卡片样式 = **M × N × K 的碎片化泥潭**。

**OLSA（Open Local Service Agent）的核心哲学**，就像操作系统的「硬件抽象层」或编译器的「中间表示（Domain IR）」：

> **内核只保留“懂本地生活决策的脑子”，并在脑子、工具与界面之间立起一层极简、稳定的「5 大生服标准原语」。**  
> **脑子按原语思考与收敛，工具按原语槽位补齐与开关，界面按原语类型设计可热插拔样式**——复杂度从 M × N × K 降维为 **M + N + K**。

---

## 核心架构总览

<div align="center">
  <img src="assets/olsa-architecture.svg" alt="OLSA Architecture — Brain, 5 Canonical Primitives, Capability Ecosystem & Surface UI Plugins" width="100%" />
</div>

OLSA 把 **「一切皆可插拔」** 践行到了极致——**连客户端界面本身，也只是一个插在内核网关上的「外壳（Host Shell）」**：
- **`@olsa/core`（Windows 内核）**：零厂商硬编码。只包含生服四大支柱宪章、5 大标准原语契约、多轮状态账本、地区/权限路由器、Layer-1 通用 MCP 总线、Host Shell 报到协议与混合语义能力自省。
- **`@olsa/gateway`（无头内核网关守护进程）**：独立运行于 `http://127.0.0.1:3098`（或嵌入同源运行），统一托管 `.data/` 本地存储、内置插件与外部 MCP，对外暴露标准 `POST /v1/handshake` 与 NDJSON `POST /v1/chat` 原语流协议。
- **`@olsa/plugins-builtin` & 外部开放生态（能力插槽）**：地图、口碑、比价、路径、个人偏好、端侧 GPS 传感，以及任意社区 Streamable HTTP MCP / Agent Plugins v1，全部平权插拔。
- **可插拔外壳家族（Host Shells）**：
  - `apps/surface`（官方 **Web 外壳 `shell.web.surface`**）：零核心业务逻辑，启动时通过 `/v1/handshake` 上报本壳支持的原语与端侧能力，支持随时在 UI 中热切换连接的远端/本地 Gateway，并内置 8 个按原语热插拔的原子界面插件；
  - `examples/cli-shell.ts`（80 行极简 **CLI 外壳 `shell.cli.minimal`**）：零 Prompt、零厂商代码，接入同一网关即刻对话；
  - 未来可按同一份 [Host Shell 协议](docs/SHELL_PROTOCOL.md) 接入 **iOS SwiftUI 外壳**、**飞书/IM 机器人外壳**、**车载语音外壳**。

---

## 核心抽象：5 大生服标准原语

OLSA 拒绝为每个细分品类（咖啡、酒吧、酒店、机票、足疗）造互不兼容的孤立体系，而是将 95% 的本地生活与旅行决策收敛到 **5 个正交原语**，且每个原语严格遵守 **「骨架硬 · 血肉软」**：

| 原语（Primitive） | 本质角色 | 硬事实槽（工具确定性灌入） | 软决策槽（大脑实时提炼） | 标准出口 & Surface 视图 |
| :--- | :--- | :--- | :--- | :--- |
| **`1. Place`** | 实体地点（餐饮/酒吧/咖啡/景点/酒店） | 精确坐标、实景多图、评分/样本量、人均、营业时间、电话 | 一句话卖点、诚实槽点、可信标签、行前直问话术 | `present_places` → `ui.card.place`（整行横滑画廊 B 版 / 左图右文 A 版 / 极简轻条） |
| **`2. Offer`** | 可交易报价（机票/酒店/火车/租车/团购） | 渠道、含税总价与币种、起降/退改/行李、**登录态口径**、原样直达预订链 | 首选拍板结论、常旅客权益折算、红眼/不可退预警 | `present_offers` & `compare_hotel_prices` → `ui.card.offer`（交互式报价卡 / 酒店四层比价卡） |
| **`3. Route`** | 时空路径（一日游/多日行程/城内交通） | 有序点位、真实路径折线、步行/驾车耗时、逐日天气 | 防折返重排逻辑、体力节奏、雨天/排队平替预案 | `plan_itinerary` → `ui.card.route`（防折返矢量行程卡） |
| **`4. State`** | 多轮决策与时空上下文 | **位置锚点（GPS/手动/未来行程）**、累计硬约束、候选池、已淘汰池 | 个人品味档案、社媒收藏审美、跨轮已核实事实 | `update_session_state` → `ui.chrome.state`（端侧定位条 + 多轮账本条） |
| **`5. Gap`** | 能力缺口与自省进化 | 缺失的原语槽位、受损支柱、绑定的真实插件 ID 或 Wishlist ID | 本轮真实卡点复盘、补齐后的质变收益 | `CapabilityRadar` → `ui.card.gap`（能力升级卡 + 进化清单 Wishlist） |

---

## 渐进式开放生态：Layer 1 零适配 + Layer 2 精装驱动

为什么 OLSA 既能**零代码接入任何外部 MCP**，又不会让体验退化成一坨纯文字？答案是 **「软硬分层 + 原语出口」**：

<div align="center">
  <img src="assets/olsa-soft-hard-flow.svg" alt="OLSA Soft-by-LLM + Hard-by-Hydration Flow" width="100%" />
</div>

1. **Layer 1 · 零适配开放总线（像 USB 通用驱动）**：
   - 在「插件与插槽中心 → 外部 MCP」直接粘贴 **GitHub Agent Plugins v1 仓库**（如 `Trip-com-Group/trip-deals-plugin`）或任意 **Streamable HTTP MCP 地址**（如 `https://mcp.kiwi.com`）。
   - OLSA 自动解包 `mcp.json`、抓取并注入 `SKILL.md` 调用约定、探活 `tools/list`（支持 JSON 与 SSE 流），并将工具隔离为 `ext__*` 挂进对话循环。
   - 借助 **`present_places`（自动触发 Geo 硬事实富化）** 与 **`present_offers`（自动渲染交易比价卡）**，**不写一行适配器代码，外部 MCP 就能立刻出原生交互卡片！**
2. **Layer 2 · 领域槽位适配器（像显卡专有驱动，按需升格）**：
   - 仅当高频核心源需要 **0 Token 抄写实景图/坐标**、**100% 确定性长链与税费保真**、或**地区自动路由与多渠道同台比价**时，才在其外层补一个 ~100 行的 Slot Adapter，并自动接管隐藏同名裸工具防撞车。

---

## 服务端能力与端侧宿主能力统一协议

所有影响生服回答质量的外部依赖，**包括获取用户 GPS 位置在内**，都平等遵循同一套 `OlsaPlugin` 协议（可开关、声明权限态、参与降级路由、被能力雷达感知），只通过 `runtime: "server" | "client"` 区分执行端：

- **`runtime: "server"`（云端 / 本机服务能力）**：高德 POI、Google Places、OSM 兜底、OpenRouter/Tavily/Reddit 口碑、本机酒店实时比价、OSRM 路径、Open-Meteo 天气、Layer-1 远端 MCP。
- **`runtime: "client"`（宿主端侧传感与私域能力）**：
  - `olsa.context.location.gps`（浏览器/手机实时米级 GPS，可随时一键关闭保护隐私）；
  - `olsa.context.location.manual`（免授权手动商圈锚定兜底）；
  - `olsa.context.profile` & `olsa.context.social-import`（本地品味档案与社媒收藏导入）；
  - 面向未来扩展：系统日历未来锚点、本机已登录 OTA 会话代理、相机拍菜单识图。

---

## Surface 原子界面插件化

Surface 层的每一个原子展示模块都按 **5 大原语** 插件化注册，切换版式或开关组件时**页面历史卡片实时热变形，无需重跑大模型**：

| Surface 插槽 | 对应原语 | 内置可热切实现 |
| :--- | :--- | :--- |
| `ui.card.place` | `Place` | **B 版整行横滑画廊**（左信息 + 右通栏实景横滑，无图自动通栏） / **A 版左图右文**（木桶同构） / **极简无图轻条** |
| `ui.card.offer` | `Offer` | **交互式报价/机票比价卡**（排序、直飞过滤、行情口径与一键直达） / **极简报价列表** |
| `ui.card.hotel` | `Offer (Hotel)` | **酒店四层比价卡**（官网权益 + 可退最低价 + 全网底价 + 登录态标注） |
| `ui.card.itinerary` | `Route` | **防折返矢量行程卡**（MapLibre 轨迹 + 逐段耗时 + 天气与平替） |
| `ui.chrome.location` | `State (Anchor)` | **端侧位置锚点条**（自动随 GPS/手动插件开关动态显隐） |
| `ui.chrome.session_ledger` | `State (Memory)` | **多轮状态账本条**（实时展示累计约束、候选池与已淘汰项） |
| `ui.trace.tool_calls` | `Meta (Trace)` | **极简过程折叠条**（`已完成 N 次检索核验 ▾`） / **完整展开胶囊** |
| `ui.card.capability_radar` | `Gap` | **混合语义能力自省升级卡**（绑定内置插件一键配置 / 写入进化清单 Wishlist） |

---

## 生服理想态四大支柱（内核宪章）

`@olsa/core` 内置与厂商无关的决策原则，驱动每一轮推理与会后语义自省：
1. **P1 · Truth & Supply Integrity（事实与供给诚信）**：只推真实在营实体；明确标出价格口径（游客参考价 / 缓存价 / 会员登录价）；无证据绝不编造。
2. **P2 · Decision Delta（决策增量）**：直接给取舍与诚实槽点，拒绝空泛堆砌与游客税雷店；路线必须可执行、防折返。
3. **P3 · Efficiency & Action Closure（效率与行动闭环）**：结论优先、卡文 100% 一致不复读；附带导航、电话直问话术或原样预订直链完成临门一脚。
4. **P4 · Multi-Turn Continuity & Convergence（多轮连续与收敛）**：由结构化 `SessionState` 兜底，跨轮不丢约束、不让已淘汰选项回潮。

---

## 快速开始

### 环境要求
- [Bun](https://bun.sh) `>= 1.2`（或 Node.js `>= 20`）
- 任意 OpenAI 兼容 / Anthropic / Gemini 大模型 API Key（进入页面右上角「模型设置」填入，或使用 OpenRouter）

### 本地运行

```bash
git clone https://github.com/mintgao/olsa.git
cd olsa
bun install

# 1. 运行内核单元测试与全仓类型检查
bun run test
bun run typecheck

# 2A. 方式一：单进程启动（内置同源网关 + Web 外壳，http://127.0.0.1:3099）
bun run dev
# 或生产构建启动：
bun run build && bun run start

# 2B. 方式二：多外壳分离运行（独立无头网关 + Web 外壳 + 命令行外壳）
bun run gateway                              # 启动 @olsa/gateway (http://127.0.0.1:3098)
bun run shell:cli "上海静安寺找 2 家自然酒小馆"  # 用 80 行 CLI 外壳连上同一内核！
OLSA_GATEWAY_URL=http://127.0.0.1:3098 bun run dev
```

### 仓库结构

```text
olsa/
├── assets/                   # OLSA 品牌 Logo（方案 B）与架构矢量图（SVG）
├── packages/
│   ├── core/                 # @olsa/core — 5 大原语、四支柱宪章、Host Shell 协议、
│   │                         #              Layer-1 MCP 总线、Harness、混合语义能力自省
│   ├── gateway/              # @olsa/gateway — 独立无头核心网关（/v1/handshake & /v1/chat）
│   └── plugins-builtin/      # @olsa/plugins-builtin — 15 个服务端 + 端侧标准参考插件
├── apps/
│   └── surface/              # 官方 Web Host Shell（Next.js 16 + MapLibre GL，零核心逻辑）
├── examples/
│   └── cli-shell.ts          # 80 行极简 CLI Host Shell 范例
└── docs/
    ├── ARCHITECTURE.md       # 深入架构设计（含 Mermaid 交互时序图）
    ├── SHELL_PROTOCOL.md     # Host Shell 外壳报到协议（Web / iOS / CLI / IM 通用）
    └── PLUGIN_SPEC.md        # 服务端 / 端侧 / MCP / Surface UI 四类插件开发指南
```

---

## 安全与本地优先边界

- **本地加密与隔离**：所有 API Key、外部 MCP 请求头、个人品味档案、进化清单均仅保存在本地 gitignored 的 `apps/surface/.data/` 目录（权限 `0600`），API 响应对前端全部脱敏掩码。
- **外部 MCP 安全护栏**：仅允许 HTTPS（或本地 `localhost`）Streamable HTTP 端点，阻断云元数据 SSRF；工具强制命名空间隔离（`ext__*`），严禁外发用户个人隐私字段。
- **MIT 开源协议**：详见 [LICENSE](LICENSE)。
