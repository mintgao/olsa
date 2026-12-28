import { handleProfileGet, handleProfilePost } from "@olsa/gateway";
import { bridgeGatewayRequest } from "@/lib/gateway-bridge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = (req: Request) =>
  bridgeGatewayRequest(req, "/v1/profile", handleProfileGet);

export const POST = (req: Request) =>
  bridgeGatewayRequest(req, "/v1/profile", handleProfilePost);
