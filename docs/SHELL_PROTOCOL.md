# OLSA Host Shell Protocol (`v0.3`)

> **Everything is Pluggable — Including the Client Itself.**
>
> In OLSA, the Web UI (`apps/surface`), a future **iOS SwiftUI App**, a **CLI terminal**, a **Lark/WhatsApp Bot**, or a **CarPlay interface** are all equal, interchangeable **Host Shells** plugged into the same headless **`@olsa/gateway`** daemon.

---

## 1. Architecture: 1 Gateway × N Pluggable Host Shells

```text
                       ┌──────────────────────────────────────┐
                       │    @olsa/gateway (Port 3098 / Embed) │
                       │  @olsa/core + Server Plugins + MCP   │
                       └──────────┬──────────┬──────────┬─────┘
                                  │          │          │
                   POST /v1/handshake  +  POST /v1/chat (NDJSON)
                                  │          │          │
               ┌──────────────────┘          │          └──────────────────┐
               ▼                             ▼                             ▼
       shell.web.surface             shell.ios.swiftui             shell.cli.minimal
    (Next.js + MapLibre GL)        (SwiftUI + MapKit + GPS)        (80-line Terminal)
```

Every Host Shell does exactly **two** things:
1. **Report Upward (`POST /v1/handshake`)**: Declare which of the **5 Canonical Primitives** (`place`, `offer`, `route`, `state`, `gap`) it can render, and which **Client-Runtime Sensors** (`runtime: "client"`, e.g. `olsa.context.location.gps`, `ios.context.calendar.eventkit`) the host device physically provides.
2. **Render Downward (`POST /v1/chat`)**: Stream NDJSON `StreamEvent`s and render each primitive natively using that platform's best UI (SwiftUI + MapKit on iOS, React + MapLibre on Web, cards on IM Bots, clean prose on CLI/Voice).

---

## 2. Step 1: Shell Registration Handshake

`POST /v1/handshake`

```json
{
  "shell": {
    "id": "shell.ios.swiftui",
    "name": "OLSA iOS Surface",
    "version": "0.1.0",
    "platform": "ios",
    "protocolVersion": "0.3",
    "supportedPrimitives": ["place", "offer", "route", "state", "gap"],
    "clientCapabilities": [
      "olsa.context.location.gps",
      "olsa.context.location.manual"
    ],
    "renderHints": {
      "compactText": false,
      "supportsInteractiveCards": true,
      "supportsMap": true
    }
  }
}
```

### Adaptive Brain Behavior
- If a shell declares `supportedPrimitives: []` or `supportsInteractiveCards: false` (like [examples/cli-shell.ts](../examples/cli-shell.ts) or a voice/CarPlay shell), `@olsa/core` automatically adapts the prompt so the Brain outputs complete, self-contained prose instead of relying on interactive cards.
- If a shell omits `olsa.context.location.gps` from `clientCapabilities`, `@olsa/gateway` automatically disables GPS sensor expectations for that shell's turn.
- Even on the Web Shell (`apps/surface`), toggling `ui.card.place` off in Surface Plugins dynamically removes `"place"` from `supportedPrimitives` and re-handshakes with the Gateway!

---

## 3. Step 2: Streaming Chat & Primitives (`POST /v1/chat`)

Request:
```json
{
  "messages": [{ "role": "user", "content": "上海静安寺附近找 3 家安静自然酒小馆" }],
  "anchor": {
    "lat": 31.224,
    "lng": 121.445,
    "label": "上海静安寺",
    "source": "gps",
    "precision": "exact_gps",
    "freshness": "live_moving",
    "providerId": "olsa.context.location.gps"
  },
  "sessionState": null,
  "hostShell": { "...same HostShellManifest..." }
}
```

Response (`Content-Type: application/x-ndjson`):
Each line is a JSON `StreamEvent`:
- `{"type":"tool_start","id":"...","name":"...","label":"..."}`
- `{"type":"tool_end","id":"...","name":"...","status":"done"}`
- `{"type":"card","card":{ "cardType":"poi_deck" | "offer_deck" | "hotel_acc" | "spatial_itinerary" | "memory_updated", ... }}`
- `{"type":"text_delta","text":"..."}`
- `{"type":"session_state","state":{ ... }}`
- `{"type":"reflection_start"}`
- `{"type":"capability_upgrade","card":{ "cardType":"capability_upgrade", ... }}`
- `{"type":"done"}`

---

## 4. Running Standalone Gateway + Multiple Shells Today

```bash
# Terminal 1 — Start Headless OLSA Gateway Daemon (http://127.0.0.1:3098)
bun run gateway

# Terminal 2 — Connect the Minimal CLI Shell (`shell.cli.minimal`)
bun run shell:cli "上海静安寺附近找 2 家安静自然酒小馆"

# Terminal 3 — Connect the Web Shell (`shell.web.surface`) to the SAME Gateway
OLSA_GATEWAY_URL=http://127.0.0.1:3098 bun run dev
# (Or open「插槽 → 界面 → 切换网关」in the Web UI and point directly to http://127.0.0.1:3098!)
```

Both shells immediately appear under **已接入本内核的外壳** inside the Gateway!
