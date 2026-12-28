import {
  buildExternalToolBindings,
  callStreamableHttpMcpTool,
} from "../external/mcp-client";
import { compileSystemPrompt } from "../prompt/compiler";
import { runHybridCapabilityReflection } from "../reflection/semantic-critic";
import { detectRegion, type PluginRegistry } from "../registry/plugin-registry";
import type { LLMConfig } from "../schema/config";
import type {
  CanonicalPlace,
  CapabilityUpgradeSuggestion,
  LocationAnchor,
  SessionState,
} from "../schema/domain";
import type { ExternalExtensionConfig } from "../schema/external";
import type { HostShellManifest } from "../schema/shell";
import type { StreamEvent, TurnTelemetry } from "../schema/telemetry";
import { cloneSessionState } from "../state/session-state";
import { runLLMTurn, type AgentMessage } from "./llm-client";
import {
  CORE_TOOL_DEFINITIONS,
  executeCoreTool,
  formatToolLabel,
} from "./tools";

export interface RunOlsaHarnessParams {
  llm: LLMConfig;
  registry: PluginRegistry;
  externalExtensions?: ExternalExtensionConfig[];
  hostShell?: HostShellManifest | null;
  history: Array<{ role: "user" | "assistant"; content: string }>;
  anchor?: LocationAnchor | null;
  sessionState?: SessionState | null;
  dismissedGapIds?: string[];
  enableSemanticReflection?: boolean;
  onWishlistCaptured?: (
    suggestions: CapabilityUpgradeSuggestion[],
    userQuery: string
  ) => void;
  maxSteps?: number;
  emit: (event: StreamEvent) => void;
}

function summarizeArgs(args: Record<string, unknown>): string {
  try {
    const raw = JSON.stringify(args);
    return raw.length > 140 ? `${raw.slice(0, 139)}…` : raw;
  } catch {
    return "{}";
  }
}

export async function runOlsaHarness(params: RunOlsaHarnessParams): Promise<void> {
  if (!params.llm.apiKey) {
    params.emit({
      type: "error",
      message:
        "尚未配置大模型 API Key。请点击右上角「模型设置」填入任意 OpenRouter / DeepSeek / OpenAI / Gemini / Claude 密钥即可开启 OLSA 对话。",
    });
    params.emit({ type: "done" });
    return;
  }

  const lastUserMsg =
    [...params.history].reverse().find((m) => m.role === "user")?.content || "";

  let sessionState = cloneSessionState(params.sessionState);
  const detectedRegion = detectRegion(
    `${lastUserMsg} ${sessionState.targetCity || ""}`,
    params.anchor
  );
  if (!sessionState.targetRegion || detectedRegion !== "GLOBAL") {
    sessionState.targetRegion = detectedRegion;
  }

  const contextBlocks = params.registry.collectContextBlocks();
  const activeContextSignals = contextBlocks.flatMap((b) => b.signals);

  const telemetry: TurnTelemetry = {
    userQuery: lastUserMsg,
    targetCity: sessionState.targetCity,
    targetRegion: sessionState.targetRegion || detectedRegion,
    archetypes: [],
    invocations: [],
    toolTraces: [],
    assistantAnswer: "",
    activeContextSignals,
    yieldedSignals: new Set<string>(activeContextSignals),
  };

  const externalExtensions = params.externalExtensions || [];
  const externalBindings = buildExternalToolBindings(externalExtensions);
  const allToolDefinitions = [
    ...CORE_TOOL_DEFINITIONS,
    ...externalBindings.definitions,
  ];

  const systemPrompt = compileSystemPrompt({
    registry: params.registry,
    sessionState,
    anchor: params.anchor,
    externalExtensions,
    hostShell: params.hostShell,
  });

  const messages: AgentMessage[] = [
    { role: "system", content: systemPrompt },
    ...params.history.slice(-16).map((m) => ({
      role: m.role,
      content: m.content,
    })),
  ];

  const retrievedPlacesCache: CanonicalPlace[] = [];
  let finalAnswerText = "";
  const maxSteps = params.maxSteps ?? 6;
  for (let step = 0; step < maxSteps; step++) {
    const turn = await runLLMTurn(
      params.llm,
      messages,
      allToolDefinitions,
      (delta) => {
        params.emit({ type: "text_delta", text: delta });
      }
    );

    if (turn.toolCalls.length === 0) {
      finalAnswerText = turn.text;
      break;
    }

    if (turn.text.trim()) {
      params.emit({ type: "reset_prose", note: turn.text.trim() });
    }

    messages.push({
      role: "assistant",
      content: turn.text,
      tool_calls: turn.toolCalls,
    });

    await Promise.all(
      turn.toolCalls.map(async (tc) => {
        const extBinding = externalBindings.lookup.get(tc.name);
        const label = extBinding
          ? `外部 MCP · ${extBinding.ext.name} · ${extBinding.tool.name}`
          : formatToolLabel(tc.name, tc.arguments);
        params.emit({ type: "tool_start", id: tc.id, name: tc.name, label });
        try {
          if (extBinding) {
            const extText = await callStreamableHttpMcpTool({
              ext: extBinding.ext,
              rawToolName: extBinding.tool.name,
              args: tc.arguments,
            });
            telemetry.toolTraces.push({
              toolName: `${extBinding.ext.slug}:${extBinding.tool.name}`,
              pluginId: extBinding.ext.id,
              argsSummary: summarizeArgs(tc.arguments),
              resultExcerpt: extText.replace(/\s+/g, " ").trim().slice(0, 260),
              ok: !extText.startsWith("[外部 MCP 返回错误]"),
            });
            params.emit({
              type: "tool_end",
              id: tc.id,
              name: tc.name,
              status: "done",
            });
            messages.push({
              role: "tool",
              tool_call_id: tc.id,
              content: extText,
            });
            return;
          }

          const result = await executeCoreTool(tc.name, tc.arguments, {
            registry: params.registry,
            telemetry,
            sessionState,
            retrievedPlacesCache,
            anchor: params.anchor,
            onSessionStateChange: (next) => {
              sessionState = next;
            },
          });
          telemetry.toolTraces.push({
            toolName: tc.name,
            pluginId: result.pluginId,
            argsSummary: summarizeArgs(tc.arguments),
            resultExcerpt: result.text.replace(/\s+/g, " ").trim().slice(0, 260),
            ok: true,
          });
          if (result.card) {
            params.emit({ type: "card", card: result.card });
          }
          params.emit({
            type: "tool_end",
            id: tc.id,
            name: tc.name,
            status: "done",
          });
          messages.push({
            role: "tool",
            tool_call_id: tc.id,
            content: result.text,
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : "工具执行失败";
          telemetry.toolTraces.push({
            toolName: tc.name,
            argsSummary: summarizeArgs(tc.arguments),
            resultExcerpt: `Error: ${msg.slice(0, 180)}`,
            ok: false,
          });
          params.emit({
            type: "tool_end",
            id: tc.id,
            name: tc.name,
            status: "error",
            detail: msg,
          });
          messages.push({
            role: "tool",
            tool_call_id: tc.id,
            content: `Tool error: ${msg}`,
          });
        }
      })
    );
  }

  telemetry.assistantAnswer = finalAnswerText;

  // Finalize multi-turn SessionState and emit immediately so the user sees zero wait
  sessionState = {
    ...sessionState,
    turnCount: sessionState.turnCount + 1,
    targetCity: telemetry.targetCity || sessionState.targetCity,
    targetRegion: telemetry.targetRegion,
  };
  params.emit({ type: "session_state", state: sessionState });

  // Post-turn Hybrid Capability Reflection (runs AFTER main answer completes -> zero first-token delay!)
  const shouldRunReflection =
    (params.enableSemanticReflection ?? true) &&
    (telemetry.invocations.length > 0 ||
      telemetry.toolTraces.length > 0 ||
      finalAnswerText.length >= 120);

  if (shouldRunReflection) {
    params.emit({ type: "reflection_start" });
    const upgradeCard = await runHybridCapabilityReflection({
      llm: params.llm,
      telemetry,
      registry: params.registry,
      externalExtensions,
      dismissedGapIds: params.dismissedGapIds,
    });
    if (upgradeCard) {
      const wishlistItems = upgradeCard.suggestions.filter(
        (s) => s.installKind === "community_roadmap"
      );
      if (wishlistItems.length > 0 && params.onWishlistCaptured) {
        try {
          params.onWishlistCaptured(wishlistItems, lastUserMsg);
        } catch {
          // never fail stream on wishlist persistence
        }
      }
      params.emit({ type: "capability_upgrade", card: upgradeCard });
    }
  }

  params.emit({ type: "done" });
}
