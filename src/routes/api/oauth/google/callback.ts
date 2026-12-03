import { createFileRoute } from "@tanstack/react-router";

/** Google sends the owner back here after "Connect Gmail". */
export const Route = createFileRoute("/api/oauth/google/callback")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const { createCtx } = await import("@/server/outreach/ctx.server");
        const { gmailConnectFinish } = await import("@/server/outreach/gmail-connect.server");
        let target = "/admin/settings?gmail=";
        try {
          const r = await gmailConnectFinish(await createCtx(), {
            state: url.searchParams.get("state"),
            code: url.searchParams.get("code"),
            error: url.searchParams.get("error"),
          });
          target += r.ok ? "connected" : `error&reason=${encodeURIComponent(r.message)}`;
        } catch (e) {
          console.error("[gmail connect]", e);
          target += "error&reason=" + encodeURIComponent("Something went wrong saving the mailbox");
        }
        return new Response(null, { status: 302, headers: { location: target } });
      },
    },
  },
});
