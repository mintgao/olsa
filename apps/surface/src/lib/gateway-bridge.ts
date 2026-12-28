/**
 * Thin bridge between Next.js Web Shell routes and @olsa/gateway.
 * - If OLSA_GATEWAY_URL is set, forwards transparently to the standalone headless gateway daemon.
 * - Otherwise executes the @olsa/gateway Web Standard handler directly in-process (zero extra setup).
 */
export async function bridgeGatewayRequest(
  req: Request,
  v1Path: string,
  embeddedHandler: (req: Request) => Promise<Response>
): Promise<Response> {
  const remoteBase = process.env.OLSA_GATEWAY_URL?.trim().replace(/\/+$/, "");
  if (!remoteBase) {
    return embeddedHandler(req);
  }

  const incomingUrl = new URL(req.url);
  const targetUrl = `${remoteBase}${v1Path}${incomingUrl.search}`;
  const headers = new Headers();
  for (const key of [
    "content-type",
    "authorization",
    "x-olsa-token",
    "x-olsa-shell-id",
    "cookie",
  ]) {
    const val = req.headers.get(key);
    if (val) headers.set(key, val);
  }

  const init: RequestInit = {
    method: req.method,
    headers,
  };
  if (req.method !== "GET" && req.method !== "HEAD") {
    init.body = await req.arrayBuffer();
  }

  const upstream = await fetch(targetUrl, init);
  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: upstream.headers,
  });
}
