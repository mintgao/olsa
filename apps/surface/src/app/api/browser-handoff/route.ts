import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { unauthorizedResponse, verifyRequestAuth } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const execFileAsync = promisify(execFile);

export async function POST(req: Request) {
  const auth = verifyRequestAuth(req);
  if (!auth.ok) return unauthorizedResponse();

  const body = (await req.json().catch(() => ({}))) as { url?: string };
  const rawUrl = (body.url || "").trim();

  if (!rawUrl || (!rawUrl.startsWith("https://") && !rawUrl.startsWith("http://"))) {
    return Response.json({ error: "仅允许打开合法的 http/https 链接" }, { status: 400 });
  }

  try {
    await execFileAsync("open", ["-a", "Google Chrome", rawUrl], { timeout: 5000 });
    return Response.json({
      ok: true,
      message: "已在本机 Google Chrome 打开（复用已登录会员态）",
    });
  } catch {
    try {
      await execFileAsync("open", [rawUrl], { timeout: 5000 });
      return Response.json({ ok: true, message: "已在本机默认浏览器打开" });
    } catch {
      return Response.json(
        { error: "无法在本机唤起浏览器，请直接在当前页面点开链接" },
        { status: 500 }
      );
    }
  }
}
