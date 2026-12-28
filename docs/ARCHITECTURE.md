# OLSA Architecture Specification (`v0.2 · Project Beijing`)

> **Core Thesis**: Generic agent frameworks connect models, tools, and UIs only through raw text, creating an $M \times N \times K$ integration tangle. OLSA introduces a thin, domain-native **5-Primitive Intermediate Representation (Domain IR)** so that **Brain**, **Capabilities (Server + Client + Open MCP)**, and **Surface UI** evolve independently ($M + N + K$).

---

## 1. System Overview

![OLSA Architecture Overview](../assets/olsa-architecture.svg)

| Layer | Package | Owns | Explicitly Forbidden |
| :--- | :--- | :--- | :--- |
| **Core Brain** | `@olsa/core` | 4-Pillar Constitution, 5 Canonical Primitives, `SessionState`, `PluginRegistry` (Region / Tier / Runtime router), Layer-1 Streamable HTTP MCP Bus, Dynamic Prompt Compiler, Harness, Hybrid Semantic Critic | Hardcoding any vendor (`amap`, `google`, `kiwi`, `trip`, etc.), rendering UI, touching host filesystem directly |
| **Capability Ecosystem** | `@olsa/plugins-builtin` + External MCPs + Community Plugins | Implementing standardized capabilities (`runtime: "server" \| "client"`) targeting one or more primitives, OR plugging in zero-adapter Streamable HTTP MCP / Agent Plugins v1 | Mutating kernel state directly or spoofing core tool names |
| **Surface UI** | `apps/surface` | Atomic UI plugins bound 1-to-1 to the 5 Primitives (`ui.card.place`, `ui.card.offer`, `ui.card.hotel`, `ui.card.itinerary`, `ui.chrome.location`, `ui.chrome.session_ledger`, `ui.trace.tool_calls`, `ui.card.capability_radar`), live hot-swapping, local `.data/` storage | Hardcoding vendor-specific config forms or binding UI layout to a single data provider |

---

## 2. The 5 Canonical Local-Service Primitives (`Domain IR`)

Every primitive follows the **Hard Skeleton + Soft Flesh** rule: deterministic facts are typed and hydrated by tools; subjective trade-offs and query-specific reasoning are filled freely by the LLM.

```mermaid
flowchart TB
    Brain["Core Brain (@olsa/core)<br/>4-Pillar Constitution + Harness"]

    subgraph IR["Canonical Domain IR (5 Primitives)"]
        P["1. Place<br/>Hard: coords, media[], rating, hours<br/>Soft: highlight, caveat, askScript"]
        O["2. Offer<br/>Hard: price, currency, terms, authState, url<br/>Soft: verdict, perk math, pitfall"]
        R["3. Route<br/>Hard: ordered stops, polyline, mins, weather<br/>Soft: anti-backtracking, rain backup"]
        S["4. State<br/>Hard: LocationAnchor(precision), constraints, eliminated<br/>Soft: taste profile, social vibe"]
        G["5. Gap<br/>Hard: missing slot, pillar, targetPluginId<br/>Soft: turnReflection, wishlist"]
    end

    Brain <--> IR

    subgraph Caps["Capabilities (Server + Client + Layer-1 MCP)"]
        C1["Discovery & Reviews"] --> P
        C2["Fact Hydration (Geo lookupPlace)"] --> P
        C3["Commerce & Open MCP (Flights/Hotels/Trains)"] --> O
        C4["Spatial & Reality"] --> R
        C5["Client Sensors (GPS / Manual / Profile)"] --> S
    end

    subgraph UI["Surface UI Plugins (Hot-Swappable)"]
        U1["ui.card.place (Swipe Gallery B / Media-Left A / Compact)"]
        U2["ui.card.offer & ui.card.hotel"]
        U3["ui.card.itinerary"]
        U4["ui.chrome.location & ui.chrome.session_ledger"]
        U5["ui.trace.tool_calls & ui.card.capability_radar"]
    end

    P --> U1
    O --> U2
    R --> U3
    S --> U4
    G --> U5
```

---

## 3. Soft-by-LLM + Hard-by-Hydration Pipeline

![Soft-by-LLM + Hard-by-Hydration](../assets/olsa-soft-hard-flow.svg)

### Why Unadapted External MCPs Still Produce Native Cards
1. **For `Place`**: Any unadapted discovery MCP or review stream returns messy prose. The Brain extracts soft fields (`highlight`, `caveat`, `trustBadges`, `askScript`) and calls `present_places`. Inside `present_places`, `@olsa/core` automatically invokes the highest-priority ready Geo plugin's `lookupPlace(name, city)` to hydrate deterministic hard facts (photos, exact WGS-84 coordinates, ratings, prices, opening hours, phone numbers) with anchor-distance anti-mismatch checks.
2. **For `Offer`**: Any unadapted travel/commerce MCP (e.g. `https://mcp.kiwi.com` for global flights or `Trip.com` for hotels/trains/cars) is mounted via **Layer 1 (Streamable HTTP MCP + auto-loaded `SKILL.md`)**. The Brain invokes `ext__*` tools and funnels the curated shortlist into `present_offers(kind, items, ...)`, immediately rendering Surface's interactive `OfferDeckCard` (sorting, filtering, price-scope transparency, verbatim booking links).
3. **When to Graduate to Layer 2 (Slot Adapter)**: Only when a high-frequency source requires zero-token hydration of large media/coord payloads, 100% deterministic parsing of long affiliate URLs or complex multi-tax rules, or multi-provider regional routing & deduplication. Once a Layer-2 adapter claims a tool, Layer 1 can hide the raw duplicate tool automatically.

---

## 4. Unified Server & Client Capability Runtimes

Capabilities declare `runtime: "server" | "client"` and `targetPrimitives` in `OlsaPluginManifest`:

- **`runtime: "server"`**: Runs inside the OLSA Node/Bun harness (Geo APIs, Review search, Hotel rate scraping, Routing, Reality verification, Remote MCP calls).
- **`runtime: "client"`**: Runs inside the host client (`apps/surface`, future mobile/desktop/car hosts) — e.g.:
  - `olsa.context.location.gps` (`authMode: "device_permission"`, `precision: "exact_gps"`)
  - `olsa.context.location.manual` (`authMode: "zero_key"`, `precision: "district_manual"`)
  - `olsa.context.profile` & `olsa.context.social-import` (`authMode: "local_import"`)

Because client sensors share the exact same plugin lifecycle, users can disable GPS in one tap (gracefully falling back to manual city/district anchoring), while the Brain inspects `LocationAnchor.precision` and Capability Radar can diagnose when an "around me right now" query was degraded by missing `exact_gps`.

---

## 5. Hybrid Semantic Self-Reflection (`Gap` Primitive)

After the main answer finishes streaming (zero first-token latency penalty):
1. `TurnTelemetry` captures invoked built-in plugins, Layer-1 external MCP traces, `LocationAnchor` precision, and the final assistant answer.
2. `runHybridCapabilityReflection` asks a low-reasoning-effort Critic LLM to identify concrete primitive-slot bottlenecks against the 4 Pillars:
   - Maps resolvable gaps strictly to whitelisted unconfigured built-in plugins (`builtin_configure`, with in-place rerun);
   - Captures genuinely missing ecosystem capabilities into the cross-session **Capability Wishlist** (`community_roadmap`);
   - Gracefully falls back to deterministic rules (`evaluateCapabilityRadar`) on error or timeout.
