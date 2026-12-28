import { GATEWAY_VERSION, PROTOCOL_VERSION, routeGatewayRequest } from "./handlers";
import { resolveOlsaDataDir } from "./storage";

const port = Number(process.env.OLSA_GATEWAY_PORT || 3098);
const hostname = process.env.OLSA_GATEWAY_HOST || "0.0.0.0";

const server = Bun.serve({
  port,
  hostname,
  idleTimeout: 120,
  fetch(req) {
    return routeGatewayRequest(req);
  },
});

console.log(
  `[OLSA Gateway v${GATEWAY_VERSION} · Protocol v${PROTOCOL_VERSION}] listening on http://127.0.0.1:${server.port}`
);
console.log(`[OLSA Gateway] Data directory: ${resolveOlsaDataDir()}`);
console.log(
  `[OLSA Gateway] Ready for any pluggable Host Shell (Web / iOS / CLI / IM Bot) at POST /v1/handshake & POST /v1/chat`
);
