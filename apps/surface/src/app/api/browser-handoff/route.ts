import { handleBrowserHandoffPost } from "@olsa/gateway";
import { bridgeGatewayRequest } from "@/lib/gateway-bridge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = (req: Request) =>
  bridgeGatewayRequest(req, "/v1/browser-handoff", handleBrowserHandoffPost);
