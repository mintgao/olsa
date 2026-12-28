"use client";

import type { GatewayHandshakeResponse, HostShellManifest } from "@olsa/core";
import { WEB_SHELL_ID } from "./manifest";

const STORAGE_KEY_URL = "olsa_gateway_url";
const STORAGE_KEY_TOKEN = "olsa_gateway_token";

export interface GatewayConnectionConfig {
  /** Empty string = embedded/same-origin gateway; otherwise e.g. http://127.0.0.1:3098 */
  baseUrl: string;
  token: string;
}

export function readGatewayConnection(): GatewayConnectionConfig {
  if (typeof window === "undefined") return { baseUrl: "", token: "" };
  return {
    baseUrl: (window.localStorage.getItem(STORAGE_KEY_URL) || "")
      .trim()
      .replace(/\/+$/, ""),
    token: (window.localStorage.getItem(STORAGE_KEY_TOKEN) || "").trim(),
  };
}

export function writeGatewayConnection(cfg: GatewayConnectionConfig): void {
  if (typeof window === "undefined") return;
  const cleanUrl = cfg.baseUrl.trim().replace(/\/+$/, "");
  const cleanToken = cfg.token.trim();
  if (cleanUrl) window.localStorage.setItem(STORAGE_KEY_URL, cleanUrl);
  else window.localStorage.removeItem(STORAGE_KEY_URL);
  if (cleanToken) window.localStorage.setItem(STORAGE_KEY_TOKEN, cleanToken);
  else window.localStorage.removeItem(STORAGE_KEY_TOKEN);
}

/**
 * Resolves a canonical Gateway endpoint (`/v1/...`) against either:
 * - Same-origin embedded bridge (`/api/...`) when baseUrl is empty
 * - A standalone or remote OLSA Gateway (`${baseUrl}/v1/...`) when configured
 */
export function resolveGatewayEndpoint(
  endpointName: string,
  overrideCfg?: GatewayConnectionConfig
): { url: string; headers: Record<string, string> } {
  const cfg = overrideCfg ?? readGatewayConnection();
  const cleanName = endpointName.replace(/^\/+/, "");
  const headers: Record<string, string> = {
    "X-OLSA-Shell-Id": WEB_SHELL_ID,
  };
  if (cfg.token) {
    headers["Authorization"] = `Bearer ${cfg.token}`;
    headers["X-OLSA-Token"] = cfg.token;
  }

  if (cfg.baseUrl) {
    return {
      url: `${cfg.baseUrl}/v1/${cleanName}`,
      headers,
    };
  }
  return {
    url: `/api/${cleanName}`,
    headers,
  };
}

export async function gatewayFetch(
  endpointName: string,
  init?: RequestInit,
  overrideCfg?: GatewayConnectionConfig
): Promise<Response> {
  const { url, headers: baseHeaders } = resolveGatewayEndpoint(
    endpointName,
    overrideCfg
  );
  const merged = new Headers(baseHeaders);
  if (init?.headers) {
    new Headers(init.headers).forEach((v, k) => merged.set(k, v));
  }
  return fetch(url, {
    ...init,
    headers: merged,
  });
}

export async function performShellHandshake(
  manifest: HostShellManifest,
  overrideCfg?: GatewayConnectionConfig
): Promise<GatewayHandshakeResponse> {
  const res = await gatewayFetch(
    "handshake",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ shell: manifest }),
    },
    overrideCfg
  );
  const data = (await res.json()) as GatewayHandshakeResponse & { error?: string };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `网关握手失败 (HTTP ${res.status})`);
  }
  return data;
}
