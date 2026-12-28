export type ExternalExtensionSourceKind = "agent_plugin_github" | "mcp_http";

export type ExternalExtensionStatus = "ready" | "connected_empty" | "error";

export interface ExternalMcpToolSpec {
  /** Upstream raw tool name declared by MCP tools/list */
  name: string;
  /** Safe namespaced tool name exposed to LLM (<= 64 chars, [a-zA-Z0-9_-]) */
  exposedName: string;
  description: string;
  inputSchema: Record<string, unknown>;
  readOnlyHint?: boolean;
}

export interface ExternalExtensionConfig {
  id: string;
  slug: string;
  name: string;
  description?: string;
  version?: string;
  sourceKind: ExternalExtensionSourceKind;
  sourceInput: string;
  repoUrl?: string;
  mcpUrl: string;
  headers?: Record<string, string>;
  enabled: boolean;
  skillName?: string;
  skillMarkdown?: string;
  serverName?: string;
  serverVersion?: string;
  tools: ExternalMcpToolSpec[];
  status: ExternalExtensionStatus;
  statusMessage?: string;
  serviceNotice?: string;
  lastProbedAt: string;
}

export interface ExternalExtensionStatusView
  extends Omit<ExternalExtensionConfig, "mcpUrl" | "headers"> {
  mcpUrlMasked: string;
  hasCustomHeaders: boolean;
  headerKeys: string[];
  skillLength: number;
}
