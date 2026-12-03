import { createFileRoute } from "@tanstack/react-router";

/** WhatsApp Cloud API, Messenger and Instagram webhooks (one Meta app, one callback URL). */
export const Route = createFileRoute("/api/webhooks/meta")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { readEnv } = await import("@/server/outreach/ctx.server");
        const { verifyMetaSubscription } = await import("@/server/outreach/webhook.server");
        return verifyMetaSubscription(readEnv(), new URL(request.url));
      },
      POST: async ({ request }) => {
        const raw = await request.text();
        const { createCtx } = await import("@/server/outreach/ctx.server");
        const { handleMetaEvent } = await import("@/server/outreach/webhook.server");
        try {
          return await handleMetaEvent(
            await createCtx(),
            raw,
            request.headers.get("x-hub-signature-256"),
          );
        } catch (e) {
          console.error("[meta webhook]", e);
          // 500 makes Meta retry later; ingestion is idempotent on message id.
          return new Response("Error", { status: 500 });
        }
      },
    },
  },
});
