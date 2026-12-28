# OLSA Plugin & Extension Specification (`v0.2`)

OLSA supports **four ways to extend the system**, all aligned to the **5 Canonical Primitives** (`place`, `offer`, `route`, `state`, `gap`):

1. **Layer 1 — Zero-Code External MCP / Agent Plugins v1** (paste a GitHub repo or Streamable HTTP MCP URL in UI)
2. **Layer 2 — Native Server Capability Plugin** (`OlsaPlugin`, `runtime: "server"`)
3. **Client / Host Capability Plugin** (`OlsaPlugin`, `runtime: "client"`, e.g. GPS / Calendar / App Handoff)
4. **Surface Atomic UI Plugin** (`SurfacePlugin`, hot-swappable React renderer bound to a primitive slot)

---

## 1. Layer 1: Zero-Code External MCP / Agent Plugins v1

No TypeScript required. Open **Capabilities Hub → 外部 MCP** and paste either:
- A **GitHub Agent Plugins v1** repository URL (containing `mcp.json` / `.mcp.json` / `server.json` and optional `skills/*/SKILL.md`), e.g.:
  `https://github.com/Trip-com-Group/trip-deals-plugin`
- A **Streamable HTTP MCP** endpoint URL (supporting `application/json` and `text/event-stream` SSE), e.g.:
  `https://mcp.kiwi.com`

OLSA automatically:
- Discovers tools via `initialize` + `tools/list` and namespaces them as `ext__<slug>__<tool>`;
- Injects `SKILL.md` calling rules into the dynamic system prompt;
- Lets the Brain route entity results into `present_places` (with automatic Geo photo/rating hydration) and transaction results into `present_offers` (interactive Offer cards).

---

## 2. Layer 2: Native Capability Plugin (`OlsaPlugin`)

Every built-in and community capability implements `OlsaPlugin` from `@olsa/core`:

```ts
import type { GeoPlugin } from "@olsa/core";

export const tabelogGeoPlugin: GeoPlugin = {
  manifest: {
    id: "community.geo.tabelog",
    name: "Tabelog 美食检索",
    shortName: "Tabelog",
    version: "0.1.0",
    slot: "geo",
    runtime: "server",
    capabilityRole: "hydration",
    targetPrimitives: ["place"],
    tier: "enhanced",
    regions: ["JP"],
    authMode: "api_key",
    providesSignals: ["jp_verified_poi", "live_opening_hours", "local_rating", "price_tier"],
    description: "为日本地区找店提供精准本地评分、营业时段与人均区间。",
    upgradePitch: "接入 Tabelog 后，日本找店可直接按本地高分筛掉游客雷店。",
    configFields: [
      {
        key: "apiKey",
        label: "Tabelog API / Proxy Key",
        type: "secret",
        required: true,
        placeholder: "输入密钥",
      },
    ],
  },
  isReady(ctx) {
    return Boolean(ctx.settings.apiKey?.trim());
  },
  getAuthState(ctx) {
    return ctx.settings.apiKey?.trim() ? "api_authenticated" : "unconfigured";
  },
  async lookupPlace(name, city, ctx) {
    // Hydrates hard facts (photos, rating, hours, coords) for venues found by review/MCP sources
    return null;
  },
  async searchPlaces(input, ctx) {
    return {
      places: [],
      summaryText: "",
      signals: ["jp_verified_poi", "local_rating"],
      evidenceLevel: "live_api",
    };
  },
};
```

### Client / Host Capability Plugins (`runtime: "client"`)

Host-side sensors (such as `olsa.context.location.gps` and `olsa.context.location.manual`) implement the exact same `ContextPlugin` contract with `runtime: "client"` and `targetPrimitives: ["state"]`. The host client checks plugin enabled/ready state before enabling hardware permissions (e.g., `navigator.geolocation`) and feeds structured `LocationAnchor` objects (with `precision` & `freshness`) into each turn.

---

## 3. Surface Atomic UI Plugins (`SurfacePlugin`)

Any Surface UI module registers against a primitive slot in `apps/surface/src/plugins/registry.ts`:

- `ui.card.place` — renders `POIDeckCard` (`Place` primitive)
- `ui.card.offer` — renders `OfferDeckCard` (`Offer` primitive: flights, trains, car rentals, dining deals)
- `ui.card.hotel` — renders `HotelAccCard` (`Offer` hotel 4-layer comparison)
- `ui.card.itinerary` — renders `SpatialItineraryCard` (`Route` primitive)
- `ui.chrome.location` — renders `LocationAnchor` bar (`State` client location slot)
- `ui.chrome.session_ledger` — renders `SessionState` ledger strip (`State` multi-turn slot)
- `ui.trace.tool_calls` — renders execution trace (`Meta` slot)
- `ui.card.capability_radar` — renders `CapabilityUpgradeCard` (`Gap` slot)

Switching any UI plugin hot-swaps all rendered cards immediately in place with zero LLM re-execution.
