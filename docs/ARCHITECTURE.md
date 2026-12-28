# OLSA Architecture Specification (`v0.3 · Project Beijing`)

> **Core Thesis**: Generic agent frameworks connect models, tools, and clients only through raw text, creating an M × N × K integration tangle. OLSA introduces a thin, domain-native **5-Primitive Intermediate Representation (Domain IR)** and a headless **Gateway + Host Shell Handshake Protocol** so that **Brain**, **Capabilities (Server + Client + Open MCP)**, and **Host Shells (Web / CLI / iOS / IM / CarPlay)** evolve independently (M + N + K).

---

## 1. System Overview

![OLSA Architecture Overview](../assets/olsa-architecture.svg)

| Layer | Package | Owns | Explicitly Forbidden |
| :--- | :--- | :--- | :--- |
| **Core Brain** | `@olsa/core` | 4-Pillar Constitution, 5 Canonical Primitives, `HostShellManifest`, `SessionState`, `PluginRegistry` (Region / Tier / Runtime router), Layer-1 Streamable HTTP MCP Bus, Dynamic Prompt Compiler, Harness, Hybrid Semantic Critic | Hardcoding any vendor (`amap`, `google`, `kiwi`, `trip`, etc.), rendering UI, touching host filesystem directly |
| **Capability Ecosystem** | `@olsa/plugins-builtin` + External MCPs + Community Plugins | Implementing standardized capabilities (`runtime: "server" \| "client"`) targeting one or more primitives, OR plugging in zero-adapter Streamable HTTP MCP / Agent Plugins v1 | Mutating kernel state directly or spoofing core tool names |
| **Headless Gateway** | `@olsa/gateway` | Standalone HTTP/NDJSON daemon (`POST /v1/handshake`, `POST /v1/chat`, `/v1/plugins`, `/v1/config`), shell registry (`shells.json`), token auth & CORS, local `.data/` persistence, scoping `runtime: "client"` plugins to each shell's declared `clientCapabilities` | Containing any HTML/React/UI code or assuming a specific client platform |
| **Pluggable Host Shells** | `apps/surface` (`shell.web.surface`), `examples/cli-shell.ts` (`shell.cli.minimal`), future iOS SwiftUI / IM Bot / CarPlay | Declaring `HostShellManifest` on boot, mapping the 5 Primitives to platform-native UX (Web cards, CLI ANSI blocks, SwiftUI views), supplying client device sensors (`gps`, `camera`, `haptics`), and hot-swapping Gateway endpoints | Running agent loops, storing API keys, or hardcoding vendor-specific config forms |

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

    subgraph GW["Headless Gateway (@olsa/gateway)"]
        H["/v1/handshake (HostShellManifest) · /v1/chat (NDJSON)"]
    end

    subgraph Shells["Pluggable Host Shells (Everything-Pluggable Clients)"]
        U1["shell.web.surface · Web UI (6 Atomic Surface Slots)"]
        U2["shell.cli.minimal · Terminal ANSI Shell"]
        U3["shell.ios.swiftui · Native iOS (CoreLocation + MapKit)"]
        U4["shell.im.bot / CarPlay · Any HTTP+NDJSON Client"]
    end

    P --> H
    O --> H
    R --> H
    S --> H
    G --> H
    H --> U1
    H --> U2
    H --> U3
    H --> U4
```

---

## 2.5 Headless Gateway & Pluggable Host Shell Protocol (`v0.3`)

In OLSA, **even the client itself is just a pluggable shell**:

1. **Shell Handshake (`POST /v1/handshake`)**: Any client (Web, CLI, iOS, IM Bot, CarPlay) connects to `@olsa/gateway` and declares a `HostShellManifest` listing:
   - `supportedPrimitives`: Which of the 5 Primitives (`place | offer | route | state | gap`) this shell can render natively.
   - `clientCapabilities`: Which `runtime: "client"` device sensors this shell can supply (`location.gps`, `location.manual`, `camera`, `haptics`, etc.).
   - `uiSlots`: Atomic UI modules currently enabled inside the shell.
2. **Dynamic Brain Adaptation**: `@olsa/core`'s prompt compiler reads `hostShell` on every turn:
   - When a shell turns off `place` or `offer` cards (or is a text-only CLI/IM shell), the Brain automatically shifts into complete, self-contained prose with inline addresses, prices, and verbatim links instead of relying on hidden interactive cards.
   - `@olsa/gateway` automatically scopes `runtime: "client"` device plugins (e.g. GPS) to what the active shell actually supports.
3. **Zero-Friction Local & Remote Deployment**: `apps/surface` can either embed `@olsa/gateway` in-process (zero-config `bun run start`) or point live to any standalone `@olsa/gateway` daemon (`bun run gateway` on `:3098`, or a Tailscale/Cloud host) via the inline Gateway Switcher in the Surface drawer.

See [`docs/SHELL_PROTOCOL.md`](./SHELL_PROTOCOL.md) for the full wire contract, JSON schemas, and SwiftUI / CLI client examples.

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
