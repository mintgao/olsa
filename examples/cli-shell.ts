#!/usr/bin/env bun
/**
 * OLSA Minimal CLI Host Shell (`shell.cli.minimal`)
 *
 * Demonstrates OLSA's "Everything Pluggable — Even the Client is a Shell" philosophy.
 * This ~80-line shell contains ZERO LLM logic, ZERO prompts, and ZERO provider APIs.
 * It simply handshakes with any OLSA Gateway (`bun run gateway`) and consumes the 5-Primitive NDJSON stream.
 *
 * Usage:
 *   1. Terminal 1: bun run gateway
 *   2. Terminal 2: bun run shell:cli "上海静安寺附近找2家安静自然酒小馆"
 */

import type { GatewayHandshakeResponse, HostShellManifest, StreamEvent } from "@olsa/core";

const GATEWAY_URL = (process.env.OLSA_GATEWAY_URL || "http://127.0.0.1:3098").replace(
  /\/+$/,
  ""
);
const TOKEN = process.env.OLSA_TOKEN?.trim() || "";

const CLI_SHELL_MANIFEST: HostShellManifest = {
  id: "shell.cli.minimal",
  name: "OLSA Minimal CLI Shell",
  version: "0.3.0",
  platform: "cli",
  protocolVersion: "0.3",
  // Declares empty interactive primitive support -> Core Brain adapts to complete concise prose!
  supportedPrimitives: [],
  clientCapabilities: [],
  renderHints: {
    compactText: true,
    supportsInteractiveCards: false,
    supportsMap: false,
  },
};

function authHeaders(): Record<string, string> {
  const h: Record<string, string> = {
    "Content-Type": "application/json",
    "X-OLSA-Shell-Id": CLI_SHELL_MANIFEST.id,
  };
  if (TOKEN) {
    h["Authorization"] = `Bearer ${TOKEN}`;
    h["X-OLSA-Token"] = TOKEN;
  }
  return h;
}

async function main() {
  const prompt = process.argv.slice(2).join(" ").trim();

  // 1. Handshake with OLSA Gateway
  const hsRes = await fetch(`${GATEWAY_URL}/v1/handshake`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ shell: CLI_SHELL_MANIFEST }),
  });
  if (!hsRes.ok) {
    console.error(`Handshake failed (${hsRes.status}): ${await hsRes.text()}`);
    process.exit(1);
  }
  const hs = (await hsRes.json()) as GatewayHandshakeResponse;
  console.log(
    `[OLSA CLI Shell] Connected to Gateway v${hs.gatewayVersion} (model=${hs.llmModel || "unconfigured"}, serverPlugins=${hs.activeServerPluginsCount}, externalMCP=${hs.externalExtensionsCount}, registeredShells=${hs.connectedShells.map((s) => s.manifest.id).join(", ")})`
  );

  if (!prompt) {
    console.log('\nPass a prompt to chat, e.g.:\n  bun run shell:cli "上海静安寺附近找2家安静自然酒小馆"');
    return;
  }

  // 2. Stream NDJSON events from /v1/chat
  const chatRes = await fetch(`${GATEWAY_URL}/v1/chat`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({
      messages: [{ role: "user", content: prompt }],
      hostShell: CLI_SHELL_MANIFEST,
    }),
  });
  if (!chatRes.ok || !chatRes.body) {
    console.error(`Chat failed (${chatRes.status}): ${await chatRes.text()}`);
    process.exit(1);
  }

  const reader = chatRes.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split("\n");
    buf = lines.pop() || "";

    for (const line of lines) {
      if (!line.trim()) continue;
      const evt = JSON.parse(line) as StreamEvent;
      if (evt.type === "tool_start") {
        console.log(`\n  ▸ ${evt.label}`);
      } else if (evt.type === "text_delta") {
        process.stdout.write(evt.text);
      } else if (evt.type === "card") {
        console.log(`\n  [Primitive Card: ${evt.card.cardType}]`);
      } else if (evt.type === "capability_upgrade") {
        console.log(
          `\n\n[Gap Reflection] ${evt.card.turnReflection || evt.card.suggestions[0]?.gapSummary || ""}`
        );
      } else if (evt.type === "error") {
        console.error(`\n[Error] ${evt.message}`);
      }
    }
  }
  console.log("\n");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
