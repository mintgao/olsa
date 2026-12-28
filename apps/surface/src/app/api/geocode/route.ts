import { detectRegion } from "@olsa/core";
import { reverseGeocodeOpenSource } from "@olsa/plugins-builtin";
import { unauthorizedResponse, verifyRequestAuth } from "@/lib/auth";
import { createOlsaRuntime } from "@/lib/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const auth = verifyRequestAuth(req);
  if (!auth.ok) return unauthorizedResponse();

  const body = (await req.json().catch(() => ({}))) as {
    query?: string;
    lat?: number;
    lng?: number;
  };

  const { config, registry } = createOlsaRuntime();

  if (typeof body.lat === "number" && typeof body.lng === "number") {
    const amapKey = config.plugins["olsa.geo.amap"]?.enabled
      ? config.plugins["olsa.geo.amap"]?.settings?.apiKey
      : undefined;
    const label = await reverseGeocodeOpenSource(body.lat, body.lng, amapKey);
    return Response.json({ ok: true, lat: body.lat, lng: body.lng, label });
  }

  if (body.query?.trim()) {
    const region = detectRegion(body.query);
    const geoPlugins = registry.resolveGeo(region);
    for (const { plugin, ctx } of geoPlugins) {
      if (!plugin.geocode) continue;
      const res = await plugin.geocode(body.query.trim(), ctx);
      if (res) {
        return Response.json({ ok: true, ...res, providerId: plugin.manifest.id });
      }
    }
    return Response.json({ ok: false, error: "未找到对应位置，请尝试写清城市与商圈名" }, { status: 404 });
  }

  return Response.json({ ok: false, error: "请提供 query 或 lat/lng" }, { status: 400 });
}
