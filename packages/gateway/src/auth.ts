import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { resolveOlsaDataDir } from "./storage";

export const AUTH_COOKIE_NAME = "olsa_token";

interface AccessRecord {
  token: string;
  createdAt: string;
}

function accessFilePath(): string {
  const dir = resolveOlsaDataDir();
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  return path.join(dir, "access.json");
}

export function getOrCreateAccessToken(): string {
  const file = accessFilePath();
  if (fs.existsSync(file)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(file, "utf-8")) as AccessRecord;
      if (parsed && typeof parsed.token === "string" && parsed.token.length >= 16) {
        return parsed.token;
      }
    } catch {
      // regenerate
    }
  }
  const token = crypto.randomBytes(18).toString("base64url");
  const record: AccessRecord = { token, createdAt: new Date().toISOString() };
  fs.writeFileSync(file, JSON.stringify(record, null, 2), { mode: 0o600 });
  return token;
}

function timingSafeMatch(candidate: string | null | undefined, expected: string): boolean {
  if (!candidate) return false;
  const a = Buffer.from(candidate);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function parseCookie(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return null;
}

export function isLocalDirectRequest(req: Request): boolean {
  if (
    req.headers.get("cf-connecting-ip") ||
    req.headers.get("cf-ray") ||
    req.headers.get("x-real-ip")
  ) {
    return false;
  }

  const xff = req.headers.get("x-forwarded-for");
  if (xff) {
    const ips = xff.split(",").map((s) => s.trim().toLowerCase());
    const allLoopback = ips.every(
      (ip) => ip === "127.0.0.1" || ip === "::1" || ip === "::ffff:127.0.0.1"
    );
    if (!allLoopback) return false;
  }

  const host = (req.headers.get("host") || "").toLowerCase();
  const hostname = host.split(":")[0];
  return hostname === "127.0.0.1" || hostname === "localhost" || hostname === "[::1]";
}

export function extractTokenFromRequest(req: Request): string | null {
  const headerToken = req.headers.get("x-olsa-token");
  if (headerToken) return headerToken;
  const authHeader = req.headers.get("authorization");
  if (authHeader && /^Bearer\s+/i.test(authHeader)) {
    return authHeader.replace(/^Bearer\s+/i, "").trim();
  }
  const cookieToken = parseCookie(req.headers.get("cookie"), AUTH_COOKIE_NAME);
  if (cookieToken) return cookieToken;
  try {
    const url = new URL(req.url);
    return url.searchParams.get("token");
  } catch {
    return null;
  }
}

export function isValidToken(candidate: string | null | undefined): boolean {
  return timingSafeMatch(candidate, getOrCreateAccessToken());
}

export function verifyRequestAuth(req: Request): { ok: boolean; isLocal: boolean } {
  if (isLocalDirectRequest(req)) return { ok: true, isLocal: true };
  if (isValidToken(extractTokenFromRequest(req))) return { ok: true, isLocal: false };
  return { ok: false, isLocal: false };
}

export function unauthorizedResponse(): Response {
  return Response.json(
    { error: "未授权访问，请通过本机或携带 OLSA 访问令牌连接网关。" },
    { status: 401 }
  );
}
