import { detectRegion } from "@olsa/core";
import { unauthorizedResponse, verifyRequestAuth } from "@/lib/auth";
import { createOlsaRuntime } from "@/lib/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const auth = verifyRequestAuth(req);
  if (!auth.ok) return unauthorizedResponse();

  const body = (await req.json().catch(() => ({}))) as {
    hotelName?: string;
    city?: string;
    checkIn?: string;
    checkOut?: string;
    adults?: number;
    roomPreference?: string;
  };

  if (!body.hotelName || !body.city) {
    return Response.json({ error: "缺少 hotelName 或 city" }, { status: 400 });
  }

  const { registry } = createOlsaRuntime();
  const region = detectRegion(`${body.city} ${body.hotelName}`);
  const geoFn = async (q: string) => {
    for (const { plugin, ctx } of registry.resolveGeo(region)) {
      if (!plugin.geocode) continue;
      const r = await plugin.geocode(q, ctx);
      if (r) return r;
    }
    return null;
  };

  for (const { plugin, ctx } of registry.resolveHotelCommerce(region)) {
    const res = await plugin.compareHotel(
      {
        hotelName: body.hotelName,
        city: body.city,
        checkIn: body.checkIn,
        checkOut: body.checkOut,
        adults: body.adults,
        roomPreference: body.roomPreference,
        replacePrevious: true,
      },
      ctx,
      geoFn
    );
    if (res.card) {
      return Response.json({ ok: true, card: res.card, summaryText: res.summaryText });
    }
  }

  return Response.json({ ok: false, error: "未能刷新酒店比价" }, { status: 404 });
}
