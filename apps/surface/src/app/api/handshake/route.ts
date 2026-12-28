import { handleHandshakeGet, handleHandshakePost } from "@olsa/gateway";
import { bridgeGatewayRequest } from "@/lib/gateway-bridge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = (req: Request) =>
  bridgeGatewayRequest(req, "/v1/handshake", handleHandshakeGet);

export const POST = (req: Request) =>
  bridgeGatewayRequest(req, "/v1/handshake", handleHandshakePost);
