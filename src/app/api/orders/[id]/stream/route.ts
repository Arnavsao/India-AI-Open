import { handle, requireUser } from "@/app/api/_lib/http";
import { orderUpdate } from "@/services/orders";

export const maxDuration = 300; // seconds

// The stream closes itself before the function's time limit; the browser's EventSource then reconnects.
const CLOSE_AFTER_MS = 270_000;

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => (clearTimeout(timer), resolve()), { once: true });
  });
}

// GET /api/orders/<id>/stream: Server-Sent Events, one OrderUpdate now and one at each status change. There is no
// polling: the change times are known, so the server sleeps until the next one.
export const GET = handle(async (req, ctx) => {
  const profile = await requireUser(req);
  const { id } = await ctx.params;
  // Read before streaming, so an unknown order gets a normal 404.
  let update = await orderUpdate(profile, id);
  const closeAt = Date.now() + CLOSE_AFTER_MS;
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        // Reconnect after a second if the connection drops.
        controller.enqueue(encoder.encode("retry: 1000\n\n"));
        while (!req.signal.aborted) {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(update)}\n\n`));
          if (update.ms_to_next === null) break;
          const left = closeAt - Date.now();
          await sleep(Math.min(update.ms_to_next + 20, left), req.signal);
          if (Date.now() >= closeAt || req.signal.aborted) break;
          update = await orderUpdate(profile, id);
        }
        controller.close();
      } catch (error) {
        // The database failed mid-stream, or the browser left. Ending the stream makes the browser reconnect.
        if (!req.signal.aborted) console.error("Order stream ended early:", error);
        try { controller.close(); } catch { /* already closed */ }
      }
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform" },
  });
});
