import { unauthorizedResponse, verifyRequestAuth } from "@/lib/auth";
import { readTasteProfile, writeTasteProfile } from "@/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = verifyRequestAuth(req);
  if (!auth.ok) return unauthorizedResponse();
  return Response.json({ content: readTasteProfile() });
}

export async function POST(req: Request) {
  const auth = verifyRequestAuth(req);
  if (!auth.ok) return unauthorizedResponse();

  const body = (await req.json().catch(() => ({}))) as { content?: string };
  if (typeof body.content !== "string") {
    return Response.json({ error: "缺少 content 字段" }, { status: 400 });
  }
  const saved = writeTasteProfile(body.content);
  return Response.json({ ok: true, content: saved });
}
