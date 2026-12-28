import type { CoreToolDefinition } from "../harness/llm-client";
import { maskSecretValue } from "../registry/plugin-registry";
import type {
  ExternalExtensionConfig,
  ExternalExtensionStatus,
  ExternalExtensionStatusView,
  ExternalMcpToolSpec,
} from "../schema/external";

const SENSITIVE_QUERY_KEYS = new Set([
  "key",
  "apikey",
  "api_key",
  "token",
  "access_token",
  "secret",
  "auth",
  "password",
]);

function slugify(input: string): string {
  const cleaned = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 18);
  return cleaned || "mcp";
}

export function buildExposedMcpToolName(slug: string, rawToolName: string): string {
  const safeSlug = slugify(slug).replace(/-/g, "_");
  const safeTool = rawToolName
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  const combined = `ext__${safeSlug}__${safeTool || "tool"}`;
  return combined.slice(0, 64);
}

export function assertSafeMcpUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error(`无效的 MCP URL：${rawUrl}`);
  }
  const host = parsed.hostname.toLowerCase();
  const isLocal =
    host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]";
  if (parsed.protocol === "https:") {
    // Block cloud metadata endpoint even over HTTPS
    if (host === "169.254.169.254") {
      throw new Error("出于安全边界，禁止连接云元数据地址。");
    }
    return parsed;
  }
  if (parsed.protocol === "http:" && isLocal) {
    return parsed;
  }
  throw new Error("出于安全边界，远端 MCP 仅支持 HTTPS（本地开发支持 http://localhost）。");
}

export function maskMcpUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    for (const [k, v] of Array.from(u.searchParams.entries())) {
      if (SENSITIVE_QUERY_KEYS.has(k.toLowerCase()) && v) {
        u.searchParams.set(k, maskSecretValue(v));
      }
    }
    return u.toString();
  } catch {
    return rawUrl;
  }
}

export function toExternalExtensionView(
  ext: ExternalExtensionConfig
): ExternalExtensionStatusView {
  const headerKeys = Object.keys(ext.headers || {});
  const { mcpUrl, headers: _headers, ...rest } = ext;
  void _headers;
  return {
    ...rest,
    mcpUrlMasked: maskMcpUrl(mcpUrl),
    hasCustomHeaders: headerKeys.length > 0,
    headerKeys,
    skillLength: ext.skillMarkdown?.length || 0,
  };
}

/**
 * Parse a Streamable HTTP MCP response body, supporting both:
 * 1) Plain JSON (`application/json`)
 * 2) SSE stream (`text/event-stream` with `data: {...}` frames)
 */
export function parseMcpResponseBody(
  rawBody: string,
  expectedId?: number
): { result?: Record<string, unknown>; error?: { code?: number; message?: string } } {
  const trimmed = rawBody.trim();
  if (!trimmed) return {};

  // Fast path: direct JSON object
  if (trimmed.startsWith("{")) {
    try {
      return JSON.parse(trimmed) as {
        result?: Record<string, unknown>;
        error?: { code?: number; message?: string };
      };
    } catch {
      // fall through to SSE parser
    }
  }

  // SSE stream path: collect all `data:` JSON frames
  const payloads: Array<Record<string, unknown>> = [];
  let dataBuf: string[] = [];

  const flushBuf = () => {
    if (dataBuf.length === 0) return;
    const joined = dataBuf.join("\n").trim();
    dataBuf = [];
    if (!joined || joined === "[DONE]") return;
    try {
      const parsed = JSON.parse(joined) as Record<string, unknown>;
      payloads.push(parsed);
    } catch {
      // ignore non-JSON SSE comments/pings
    }
  };

  for (const line of rawBody.split(/\r?\n/)) {
    if (line.startsWith("data:")) {
      dataBuf.push(line.slice(5).trimStart());
    } else if (line.trim() === "") {
      flushBuf();
    }
  }
  flushBuf();

  if (payloads.length === 0) {
    throw new Error(`无法解析 MCP 响应：${trimmed.slice(0, 140)}`);
  }

  const matched =
    (expectedId !== undefined
      ? payloads.find((p) => p.id === expectedId)
      : undefined) ||
    [...payloads].reverse().find((p) => "result" in p || "error" in p) ||
    payloads[payloads.length - 1];

  return matched as {
    result?: Record<string, unknown>;
    error?: { code?: number; message?: string };
  };
}

function sanitizeJsonSchema(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { type: "object", properties: {} };
  }
  const obj = raw as Record<string, unknown>;
  const copy: Record<string, unknown> = { ...obj };
  if (!copy.type) copy.type = "object";
  if (copy.type === "object" && (!copy.properties || typeof copy.properties !== "object")) {
    copy.properties = {};
  }
  delete copy.$schema;
  return copy;
}

async function mcpJsonRpcPost(params: {
  mcpUrl: string;
  headers?: Record<string, string>;
  sessionId?: string | null;
  body: Record<string, unknown>;
  timeoutMs?: number;
}): Promise<{
  sessionId: string | null;
  result?: Record<string, unknown>;
  error?: { code?: number; message?: string };
}> {
  const safeUrl = assertSafeMcpUrl(params.mcpUrl);
  const reqHeaders: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    ...(params.headers || {}),
  };
  if (params.sessionId) {
    reqHeaders["mcp-session-id"] = params.sessionId;
  }

  const res = await fetch(safeUrl.toString(), {
    method: "POST",
    headers: reqHeaders,
    body: JSON.stringify(params.body),
    signal: AbortSignal.timeout(params.timeoutMs ?? 15000),
  });

  const nextSid = res.headers.get("mcp-session-id") || params.sessionId || null;
  const text = await res.text();

  if (!res.ok) {
    const hint = text.replace(/\s+/g, " ").trim().slice(0, 160);
    throw new Error(`MCP HTTP ${res.status}${hint ? `: ${hint}` : ""}`);
  }

  if (!text.trim()) {
    return { sessionId: nextSid };
  }

  const parsed = parseMcpResponseBody(
    text,
    typeof params.body.id === "number" ? params.body.id : undefined
  );
  return {
    sessionId: nextSid,
    result: parsed.result,
    error: parsed.error,
  };
}

export async function probeStreamableHttpMcp(params: {
  mcpUrl: string;
  slug: string;
  headers?: Record<string, string>;
}): Promise<{
  status: ExternalExtensionStatus;
  statusMessage: string;
  serverName?: string;
  serverVersion?: string;
  tools: ExternalMcpToolSpec[];
}> {
  try {
    const init = await mcpJsonRpcPost({
      mcpUrl: params.mcpUrl,
      headers: params.headers,
      body: {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-03-26",
          capabilities: {},
          clientInfo: { name: "olsa-client", version: "0.1.0" },
        },
      },
      timeoutMs: 12000,
    });

    if (init.error) {
      return {
        status: "error",
        statusMessage: `初始化失败：${init.error.message || "MCP error"}`,
        tools: [],
      };
    }

    const serverInfo = (init.result?.serverInfo || {}) as {
      name?: string;
      version?: string;
    };

    // Best-effort MCP initialized notification (some servers ignore or return 202/204)
    try {
      await mcpJsonRpcPost({
        mcpUrl: params.mcpUrl,
        headers: params.headers,
        sessionId: init.sessionId,
        body: { jsonrpc: "2.0", method: "notifications/initialized" },
        timeoutMs: 4000,
      });
    } catch {
      // ignore notification errors on stateless servers
    }

    const listed = await mcpJsonRpcPost({
      mcpUrl: params.mcpUrl,
      headers: params.headers,
      sessionId: init.sessionId,
      body: { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} },
      timeoutMs: 12000,
    });

    if (listed.error) {
      return {
        status: "error",
        statusMessage: `拉取工具列表失败：${listed.error.message || "MCP error"}`,
        serverName: serverInfo.name,
        serverVersion: serverInfo.version,
        tools: [],
      };
    }

    const rawTools = Array.isArray(listed.result?.tools)
      ? (listed.result?.tools as Array<{
          name?: string;
          description?: string;
          inputSchema?: unknown;
          annotations?: { readOnlyHint?: boolean };
        }>)
      : [];

    const usedExposed = new Set<string>();
    const tools: ExternalMcpToolSpec[] = [];

    for (const rt of rawTools) {
      if (!rt.name) continue;
      let exposedName = buildExposedMcpToolName(params.slug, rt.name);
      if (usedExposed.has(exposedName)) {
        exposedName = `${exposedName.slice(0, 60)}_${tools.length + 1}`;
      }
      usedExposed.add(exposedName);
      tools.push({
        name: rt.name,
        exposedName,
        description: (rt.description || rt.name).slice(0, 500),
        inputSchema: sanitizeJsonSchema(rt.inputSchema),
        readOnlyHint: rt.annotations?.readOnlyHint,
      });
    }

    if (tools.length === 0) {
      return {
        status: "connected_empty",
        statusMessage: `已连上 ${serverInfo.name || "远端 MCP"}，但上游当前暴露 0 个可用工具（可能处于维护/暂停期或需鉴权）`,
        serverName: serverInfo.name,
        serverVersion: serverInfo.version,
        tools: [],
      };
    }

    return {
      status: "ready",
      statusMessage: `已就绪 · 发现 ${tools.length} 个实时 MCP 工具`,
      serverName: serverInfo.name,
      serverVersion: serverInfo.version,
      tools,
    };
  } catch (err) {
    return {
      status: "error",
      statusMessage: err instanceof Error ? err.message : "MCP 连接失败",
      tools: [],
    };
  }
}

export async function callStreamableHttpMcpTool(params: {
  ext: ExternalExtensionConfig;
  rawToolName: string;
  args: Record<string, unknown>;
}): Promise<string> {
  const init = await mcpJsonRpcPost({
    mcpUrl: params.ext.mcpUrl,
    headers: params.ext.headers,
    body: {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-03-26",
        capabilities: {},
        clientInfo: { name: "olsa-client", version: "0.1.0" },
      },
    },
    timeoutMs: 12000,
  });

  if (init.error) {
    throw new Error(`外部 MCP 初始化失败：${init.error.message || "error"}`);
  }

  const callRes = await mcpJsonRpcPost({
    mcpUrl: params.ext.mcpUrl,
    headers: params.ext.headers,
    sessionId: init.sessionId,
    body: {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: {
        name: params.rawToolName,
        arguments: params.args || {},
      },
    },
    timeoutMs: 25000,
  });

  if (callRes.error) {
    throw new Error(callRes.error.message || `MCP 调用 ${params.rawToolName} 失败`);
  }

  const content = Array.isArray(callRes.result?.content)
    ? (callRes.result?.content as Array<{
        type?: string;
        text?: string;
        resource?: { text?: string; uri?: string };
      }>)
    : [];

  const textParts: string[] = [];
  for (const blk of content) {
    if (blk.type === "text" && typeof blk.text === "string" && blk.text.trim()) {
      textParts.push(blk.text.trim());
    } else if (blk.type === "resource" && blk.resource?.text) {
      textParts.push(blk.resource.text.trim());
    }
  }

  let output =
    textParts.length > 0
      ? textParts.join("\n\n")
      : JSON.stringify(callRes.result || {}, null, 2);

  if (callRes.result?.isError === true) {
    output = `[外部 MCP 返回错误] ${output}`;
  }

  const MAX_LEN = 10000;
  if (output.length > MAX_LEN) {
    output = `${output.slice(0, MAX_LEN)}\n…(已截断，原始输出共 ${output.length} 字符)`;
  }
  return output;
}

export function parseGitHubRepoSpec(
  input: string
): { owner: string; repo: string; repoUrl: string } | null {
  const trimmed = input.trim().replace(/\/+$/, "").replace(/\.git$/i, "");
  const urlMatch = trimmed.match(
    /^https?:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)(?:\/.*)?$/i
  );
  if (urlMatch) {
    const [, owner, repo] = urlMatch;
    return { owner, repo, repoUrl: `https://github.com/${owner}/${repo}` };
  }
  const shortMatch = trimmed.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/);
  if (shortMatch) {
    const [, owner, repo] = shortMatch;
    return { owner, repo, repoUrl: `https://github.com/${owner}/${repo}` };
  }
  return null;
}

async function fetchRawGitHubText(
  owner: string,
  repo: string,
  branch: string,
  filePath: string
): Promise<string | null> {
  try {
    const res = await fetch(
      `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${filePath}`,
      { signal: AbortSignal.timeout(8000) }
    );
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  }
}

function extractMcpUrlFromJson(obj: Record<string, unknown>): string | null {
  // Format 1: { mcpServers: { name: { url: "..." } } }
  const servers = obj.mcpServers as Record<string, { url?: string }> | undefined;
  if (servers && typeof servers === "object") {
    for (const s of Object.values(servers)) {
      if (typeof s?.url === "string" && s.url.startsWith("http")) return s.url.trim();
    }
  }
  // Format 2: server.json { remotes: [{ type: "streamable-http", url: "..." }] }
  const remotes = obj.remotes as Array<{ url?: string }> | undefined;
  if (Array.isArray(remotes)) {
    for (const r of remotes) {
      if (typeof r?.url === "string" && r.url.startsWith("http")) return r.url.trim();
    }
  }
  // Format 3: top-level url / mcpUrl
  if (typeof obj.mcpUrl === "string" && obj.mcpUrl.startsWith("http")) {
    return obj.mcpUrl.trim();
  }
  return null;
}

function extractServiceNoticeFromReadme(readme: string | null): string | undefined {
  if (!readme) return undefined;
  const top = readme.slice(0, 1200);
  const noticeMatch = top.match(
    /(?:Service notice|temporarily unavailable|currently suspended|服务暂停|暂时不可用)[^\n]*(?:\n>?\s*[^\n]+){0,2}/i
  );
  if (!noticeMatch) return undefined;
  return noticeMatch[0]
    .replace(/^>\s*/gm, "")
    .replace(/\*\*/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 220);
}

export async function resolveAndProbeExternalExtension(params: {
  sourceInput: string;
  customName?: string;
  headers?: Record<string, string>;
  customSkillMarkdown?: string;
}): Promise<ExternalExtensionConfig> {
  const input = params.sourceInput.trim();
  if (!input) throw new Error("请输入 GitHub 插件仓库链接或 Streamable HTTP MCP 地址。");

  const gh = parseGitHubRepoSpec(input);
  let name = params.customName?.trim() || "";
  let description = "";
  let version: string | undefined;
  let mcpUrl = "";
  let repoUrl: string | undefined;
  let skillName: string | undefined;
  let skillMarkdown = params.customSkillMarkdown?.trim() || undefined;
  let serviceNotice: string | undefined;
  let sourceKind: "agent_plugin_github" | "mcp_http" = "mcp_http";

  if (gh) {
    sourceKind = "agent_plugin_github";
    repoUrl = gh.repoUrl;
    let branch = "main";
    let treePaths: string[] = [];

    try {
      const repoRes = await fetch(
        `https://api.github.com/repos/${gh.owner}/${gh.repo}`,
        {
          headers: { Accept: "application/vnd.github+json" },
          signal: AbortSignal.timeout(8000),
        }
      );
      if (repoRes.ok) {
        const meta = (await repoRes.json()) as {
          default_branch?: string;
          description?: string;
        };
        if (meta.default_branch) branch = meta.default_branch;
        if (meta.description) description = meta.description;
      }

      const treeRes = await fetch(
        `https://api.github.com/repos/${gh.owner}/${gh.repo}/git/trees/${branch}?recursive=1`,
        {
          headers: { Accept: "application/vnd.github+json" },
          signal: AbortSignal.timeout(8000),
        }
      );
      if (treeRes.ok) {
        const treeData = (await treeRes.json()) as {
          tree?: Array<{ path?: string; type?: string }>;
        };
        treePaths = (treeData.tree || [])
          .filter((x) => x.type === "blob" && x.path)
          .map((x) => x.path!);
      }
    } catch {
      // fall back to well-known file paths on branch=main
    }

    // 1. Read plugin metadata manifest
    const pluginManifestPaths = [
      "plugin.json",
      ".claude-plugin/plugin.json",
      ".antigravity-plugin/plugin.json",
      "gemini-extension.json",
    ];
    for (const p of pluginManifestPaths) {
      if (treePaths.length > 0 && !treePaths.includes(p)) continue;
      const raw = await fetchRawGitHubText(gh.owner, gh.repo, branch, p);
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw) as {
          name?: string;
          displayName?: string;
          description?: string;
          version?: string;
          mcpServers?: Record<string, { url?: string }>;
        };
        if (!name) name = parsed.displayName || parsed.name || "";
        if (!description && parsed.description) description = parsed.description;
        if (!version && parsed.version) version = parsed.version;
        if (!mcpUrl) {
          const maybeUrl = extractMcpUrlFromJson(parsed as Record<string, unknown>);
          if (maybeUrl) mcpUrl = maybeUrl;
        }
        break;
      } catch {
        // try next
      }
    }

    // 2. Read MCP server endpoint declaration
    if (!mcpUrl) {
      const mcpCandidates = ["mcp.json", ".mcp.json", "mcp_config.json", "server.json"];
      for (const p of mcpCandidates) {
        if (treePaths.length > 0 && !treePaths.includes(p)) continue;
        const raw = await fetchRawGitHubText(gh.owner, gh.repo, branch, p);
        if (!raw) continue;
        try {
          const parsed = JSON.parse(raw) as Record<string, unknown>;
          const maybeUrl = extractMcpUrlFromJson(parsed);
          if (maybeUrl) {
            mcpUrl = maybeUrl;
            break;
          }
        } catch {
          // try next
        }
      }
    }

    if (!mcpUrl) {
      throw new Error(
        `在仓库 ${gh.owner}/${gh.repo} 中未找到 Streamable HTTP 远端 MCP 地址（检查了 mcp.json / .mcp.json / server.json）。`
      );
    }

    // 3. Auto-load SKILL.md if present and user didn't override
    if (!skillMarkdown) {
      const skillPath =
        treePaths.find((p) => /^skills\/[^/]+\/SKILL\.md$/i.test(p)) ||
        treePaths.find((p) => /(^|\/)SKILL\.md$/i.test(p));
      if (skillPath) {
        const rawSkill = await fetchRawGitHubText(gh.owner, gh.repo, branch, skillPath);
        if (rawSkill?.trim()) {
          skillName = skillPath.split("/").slice(-2, -1)[0] || gh.repo;
          // Trim to 7500 chars so external skill instructions remain prompt-hygienic
          skillMarkdown = rawSkill.trim().slice(0, 7500);
        }
      }
    }

    // 4. Check README for upstream service notice
    const readme = await fetchRawGitHubText(gh.owner, gh.repo, branch, "README.md");
    serviceNotice = extractServiceNoticeFromReadme(readme);

    if (!name) name = gh.repo;
  } else {
    const safeUrl = assertSafeMcpUrl(input);
    mcpUrl = safeUrl.toString();
    if (!name) {
      name = safeUrl.hostname.replace(/^mcp\./i, "").replace(/^www\./i, "");
    }
  }

  const slug = slugify(name || new URL(mcpUrl).hostname);
  const probe = await probeStreamableHttpMcp({
    mcpUrl,
    slug,
    headers: params.headers,
  });

  if (!params.customName?.trim() && sourceKind === "mcp_http" && probe.serverName) {
    name = probe.serverName;
  }

  const finalSlug = slugify(name || slug);
  // Ensure tool exposedNames match finalSlug
  const tools = probe.tools.map((t) => ({
    ...t,
    exposedName: buildExposedMcpToolName(finalSlug, t.name),
  }));

  const id = `ext.${finalSlug}`;

  return {
    id,
    slug: finalSlug,
    name,
    description:
      description ||
      (sourceKind === "agent_plugin_github"
        ? `通过 GitHub Agent Plugin 自动解析并挂载的外部 MCP`
        : `通过 Streamable HTTP 直接挂载的外部 MCP 扩展`),
    version: version || probe.serverVersion,
    sourceKind,
    sourceInput: input,
    repoUrl,
    mcpUrl,
    headers:
      params.headers && Object.keys(params.headers).length > 0
        ? params.headers
        : undefined,
    enabled: true,
    skillName,
    skillMarkdown,
    serverName: probe.serverName,
    serverVersion: probe.serverVersion,
    tools,
    status: probe.status,
    statusMessage: serviceNotice
      ? `${probe.statusMessage}（官方公告：${serviceNotice.slice(0, 90)}）`
      : probe.statusMessage,
    serviceNotice,
    lastProbedAt: new Date().toISOString(),
  };
}

export function buildExternalToolBindings(extensions: ExternalExtensionConfig[]): {
  definitions: CoreToolDefinition[];
  lookup: Map<string, { ext: ExternalExtensionConfig; tool: ExternalMcpToolSpec }>;
} {
  const definitions: CoreToolDefinition[] = [];
  const lookup = new Map<
    string,
    { ext: ExternalExtensionConfig; tool: ExternalMcpToolSpec }
  >();

  for (const ext of extensions) {
    if (!ext.enabled || ext.tools.length === 0) continue;
    for (const tool of ext.tools) {
      if (lookup.has(tool.exposedName)) continue;
      lookup.set(tool.exposedName, { ext, tool });
      definitions.push({
        name: tool.exposedName,
        label: `外部扩展 · ${ext.name} · ${tool.name}`,
        description: `[External MCP: ${ext.name} / ${tool.name}] ${tool.description}`,
        parameters: tool.inputSchema,
      });
    }
  }

  return { definitions, lookup };
}
