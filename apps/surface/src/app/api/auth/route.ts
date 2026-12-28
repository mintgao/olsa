import { AUTH_COOKIE_NAME, isValidToken } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { token?: string };
  if (!isValidToken(body.token)) {
    return Response.json({ ok: false, error: "无效访问令牌" }, { status: 401 });
  }
  return new Response(JSON.stringify({ ok: true }), {
    headers: {
      "Content-Type": "application/json",
      "Set-Cookie": `${AUTH_COOKIE_NAME}=${encodeURIComponent(
        body.token!
      )}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`,
    },
  });
}
