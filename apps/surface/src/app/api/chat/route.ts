import {
  runOlsaHarness,
  type LocationAnchor,
  type SessionState,
  type StreamEvent,
} from "@olsa/core";
import { unauthorizedResponse, verifyRequestAuth } from "@/lib/auth";
import { createOlsaRuntime } from "@/lib/runtime";
import { recordCapabilityWishlist } from "@/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const auth = verifyRequestAuth(req);
  if (!auth.ok) return unauthorizedResponse();

  const body = (await req.json().catch(() => ({}))) as {
    messages?: Array<{ role: "user" | "assistant"; content: string }>;
    anchor?: LocationAnchor | null;
    sessionState?: SessionState | null;
  };

  if (!Array.isArray(body.messages) || body.messages.length === 0) {
    return Response.json({ error: "messages 不能为空" }, { status: 400 });
  }

  const { config, registry } = createOlsaRuntime(body.anchor);
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const emit = (event: StreamEvent) => {
        controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
      };
      try {
        await runOlsaHarness({
          llm: config.llm,
          registry,
          externalExtensions: config.externalExtensions,
          history: body.messages!,
          anchor: body.anchor,
          sessionState: body.sessionState,
          dismissedGapIds: config.dismissedGapIds,
          enableSemanticReflection: true,
          onWishlistCaptured: (suggestions, q) => {
            recordCapabilityWishlist(suggestions, q);
          },
          emit,
        });
      } catch (err) {
        emit({
          type: "error",
          message: err instanceof Error ? err.message : "OLSA Harness 执行异常",
        });
        emit({ type: "done" });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
    },
  });
}
