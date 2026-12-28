import os from "node:os";
import QRCode from "qrcode";
import { getOrCreateAccessToken, unauthorizedResponse, verifyRequestAuth } from "@/lib/auth";
import { readMobileAccessInfo } from "@/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function detectLanIp(): string | null {
  const ifaces = os.networkInterfaces();
  for (const list of Object.values(ifaces)) {
    for (const addr of list || []) {
      if (addr.family === "IPv4" && !addr.internal) {
        return addr.address;
      }
    }
  }
  return null;
}

export async function GET(req: Request) {
  const auth = verifyRequestAuth(req);
  if (!auth.ok) return unauthorizedResponse();

  const saved = readMobileAccessInfo();
  const token = getOrCreateAccessToken();
  const lanIp = detectLanIp();
  const lanUrl = lanIp ? `http://${lanIp}:3099/?token=${encodeURIComponent(token)}` : null;

  const targetUrl = saved.url || lanUrl || `http://127.0.0.1:3099/?token=${encodeURIComponent(token)}`;
  const qrSvg =
    saved.qrSvg ||
    (await QRCode.toString(targetUrl, {
      type: "svg",
      margin: 1,
      width: 220,
      color: { dark: "#111827", light: "#ffffff" },
    }));

  return Response.json({
    ok: true,
    url: targetUrl,
    lanUrl,
    qrSvg,
  });
}
