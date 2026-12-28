import type { LLMConfig } from "../schema/config";

export interface CoreToolDefinition {
  name: string;
  label: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface AgentMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  tool_call_id?: string;
  tool_calls?: ToolCallRequest[];
}

export interface ToolCallRequest {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
  rawArguments: string;
}

export interface LLMTurnResult {
  text: string;
  toolCalls: ToolCallRequest[];
}

function safeParseJson(raw: string): Record<string, unknown> {
  if (!raw || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object"
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

async function streamOpenAICompat(
  cfg: LLMConfig,
  messages: AgentMessage[],
  tools: CoreToolDefinition[],
  onTextDelta: (text: string) => void
): Promise<LLMTurnResult> {
  const baseUrl =
    cfg.provider === "gemini" && !cfg.baseUrl.includes("generativelanguage")
      ? "https://generativelanguage.googleapis.com/v1beta/openai"
      : (cfg.baseUrl || "https://api.openai.com/v1").replace(/\/+$/, "");

  const payload = {
    model:
      cfg.model ||
      (cfg.provider === "gemini" ? "gemini-2.5-flash" : "gpt-4.1-mini"),
    messages: messages.map((m) => {
      if (m.role === "assistant" && m.tool_calls && m.tool_calls.length > 0) {
        return {
          role: "assistant",
          content: m.content || null,
          tool_calls: m.tool_calls.map((tc) => ({
            id: tc.id,
            type: "function",
            function: {
              name: tc.name,
              arguments: tc.rawArguments || JSON.stringify(tc.arguments),
            },
          })),
        };
      }
      if (m.role === "tool") {
        return {
          role: "tool",
          tool_call_id: m.tool_call_id,
          content: m.content,
        };
      }
      return { role: m.role, content: m.content };
    }),
    tools: tools.map((t) => ({
      type: "function",
      function: {
        name: t.name,
        description: t.description,
        parameters: t.parameters,
      },
    })),
    tool_choice: "auto",
    stream: true,
  };

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${cfg.apiKey}`,
  };
  if (baseUrl.includes("openrouter.ai")) {
    headers["HTTP-Referer"] = "http://localhost:3099";
    headers["X-Title"] = "OLSA (Project Beijing)";
  }

  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(90000),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`LLM API 错误 (${res.status}): ${errText.slice(0, 240)}`);
  }

  const reader = res.body?.getReader();
  if (!reader) throw new Error("LLM 响应无数据流");

  const decoder = new TextDecoder();
  let buffer = "";
  let text = "";
  const tcMap = new Map<number, { id: string; name: string; args: string }>();

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      const dataStr = trimmed.slice(5).trim();
      if (!dataStr || dataStr === "[DONE]") continue;
      try {
        const chunk = JSON.parse(dataStr) as {
          choices?: Array<{
            delta?: {
              content?: string;
              tool_calls?: Array<{
                index?: number;
                id?: string;
                function?: { name?: string; arguments?: string };
              }>;
            };
          }>;
        };
        const delta = chunk.choices?.[0]?.delta;
        if (!delta) continue;
        if (delta.content) {
          text += delta.content;
          onTextDelta(delta.content);
        }
        if (delta.tool_calls) {
          for (const tc of delta.tool_calls) {
            const idx = tc.index ?? 0;
            const prev = tcMap.get(idx) || { id: "", name: "", args: "" };
            if (tc.id) prev.id = tc.id;
            if (tc.function?.name) prev.name += tc.function.name;
            if (tc.function?.arguments) prev.args += tc.function.arguments;
            tcMap.set(idx, prev);
          }
        }
      } catch {
        // skip malformed SSE chunk
      }
    }
  }

  const toolCalls: ToolCallRequest[] = [...tcMap.entries()]
    .sort((a, b) => a[0] - b[0])
    .filter(([, v]) => v.name)
    .map(([idx, v]) => ({
      id: v.id || `call_${Date.now()}_${idx}`,
      name: v.name,
      rawArguments: v.args,
      arguments: safeParseJson(v.args),
    }));

  return { text, toolCalls };
}

async function streamAnthropic(
  cfg: LLMConfig,
  messages: AgentMessage[],
  tools: CoreToolDefinition[],
  onTextDelta: (text: string) => void
): Promise<LLMTurnResult> {
  const systemMsg = messages.find((m) => m.role === "system")?.content || "";
  const convMessages: Array<Record<string, unknown>> = [];

  for (const m of messages) {
    if (m.role === "system") continue;
    if (m.role === "user") {
      convMessages.push({ role: "user", content: m.content });
    } else if (m.role === "assistant") {
      const blocks: Array<Record<string, unknown>> = [];
      if (m.content) blocks.push({ type: "text", text: m.content });
      for (const tc of m.tool_calls || []) {
        blocks.push({
          type: "tool_use",
          id: tc.id,
          name: tc.name,
          input: tc.arguments,
        });
      }
      convMessages.push({ role: "assistant", content: blocks });
    } else if (m.role === "tool") {
      const last = convMessages[convMessages.length - 1];
      const toolResultBlock = {
        type: "tool_result",
        tool_use_id: m.tool_call_id,
        content: m.content,
      };
      if (last && last.role === "user" && Array.isArray(last.content)) {
        (last.content as unknown[]).push(toolResultBlock);
      } else {
        convMessages.push({ role: "user", content: [toolResultBlock] });
      }
    }
  }

  const baseUrl = (cfg.baseUrl || "https://api.anthropic.com")
    .replace(/\/+$/, "")
    .replace(/\/v1$/, "");
  const res = await fetch(`${baseUrl}/v1/messages`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": cfg.apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: cfg.model || "claude-sonnet-4-5",
      max_tokens: 4096,
      system: systemMsg,
      messages: convMessages,
      tools: tools.map((t) => ({
        name: t.name,
        description: t.description,
        input_schema: t.parameters,
      })),
      stream: true,
    }),
    signal: AbortSignal.timeout(90000),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Anthropic API 错误 (${res.status}): ${errText.slice(0, 240)}`);
  }

  const reader = res.body?.getReader();
  if (!reader) throw new Error("Anthropic 响应无数据流");

  const decoder = new TextDecoder();
  let buffer = "";
  let text = "";
  const blocks = new Map<
    number,
    { type: string; id: string; name: string; args: string }
  >();

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      const dataStr = trimmed.slice(5).trim();
      if (!dataStr) continue;
      try {
        const evt = JSON.parse(dataStr) as {
          type?: string;
          index?: number;
          content_block?: { type?: string; id?: string; name?: string };
          delta?: { type?: string; text?: string; partial_json?: string };
        };
        if (
          evt.type === "content_block_start" &&
          evt.index !== undefined &&
          evt.content_block
        ) {
          blocks.set(evt.index, {
            type: evt.content_block.type || "text",
            id: evt.content_block.id || "",
            name: evt.content_block.name || "",
            args: "",
          });
        } else if (
          evt.type === "content_block_delta" &&
          evt.index !== undefined &&
          evt.delta
        ) {
          const blk = blocks.get(evt.index);
          if (evt.delta.type === "text_delta" && evt.delta.text) {
            text += evt.delta.text;
            onTextDelta(evt.delta.text);
          } else if (
            evt.delta.type === "input_json_delta" &&
            evt.delta.partial_json &&
            blk
          ) {
            blk.args += evt.delta.partial_json;
          }
        }
      } catch {
        // skip
      }
    }
  }

  const toolCalls: ToolCallRequest[] = [...blocks.values()]
    .filter((b) => b.type === "tool_use" && b.name)
    .map((b, i) => ({
      id: b.id || `tool_${Date.now()}_${i}`,
      name: b.name,
      rawArguments: b.args,
      arguments: safeParseJson(b.args),
    }));

  return { text, toolCalls };
}

export async function runLLMTurn(
  cfg: LLMConfig,
  messages: AgentMessage[],
  tools: CoreToolDefinition[],
  onTextDelta: (text: string) => void
): Promise<LLMTurnResult> {
  if (cfg.provider === "anthropic") {
    return streamAnthropic(cfg, messages, tools, onTextDelta);
  }
  return streamOpenAICompat(cfg, messages, tools, onTextDelta);
}
