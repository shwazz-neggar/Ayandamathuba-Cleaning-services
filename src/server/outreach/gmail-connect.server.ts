/**
 * "Connect Gmail" button: the owner signs in with Google and the app stores the mailbox's
 * refresh token server-side (channel_credentials is service-role only). Uses Google's official
 * OAuth 2.0 web flow; GMAIL_CLIENT_ID and GMAIL_CLIENT_SECRET identify the owner's Google app.
 */
import { must, setIntegrationStatus, type Ctx } from "./ctx.server";

const SCOPES = [
  "https://www.googleapis.com/auth/gmail.send",
  "https://www.googleapis.com/auth/gmail.readonly",
];
const STATE_TTL_MS = 15 * 60_000;

export function callbackUrl(origin: string): string {
  const u = new URL(origin);
  const local = u.hostname === "localhost" || u.hostname === "127.0.0.1";
  if (u.protocol !== "https:" && !(local && u.protocol === "http:"))
    throw new Error("The app must be served over https to connect Gmail");
  return `${u.origin}/api/oauth/google/callback`;
}

function randomState(): string {
  const b = new Uint8Array(32);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

export async function gmailConnectStart(
  ctx: Ctx,
  userId: string,
  origin: string,
): Promise<{ ok: true; url: string } | { ok: false; message: string }> {
  const clientId = ctx.env["GMAIL_CLIENT_ID"];
  if (!clientId || !ctx.env["GMAIL_CLIENT_SECRET"])
    return {
      ok: false,
      message:
        "Add GMAIL_CLIENT_ID and GMAIL_CLIENT_SECRET (from your Google Cloud OAuth client) to the app's secrets first.",
    };
  const redirectUri = callbackUrl(origin);
  const state = randomState();
  const cutoff = new Date(ctx.now().getTime() - 60 * 60_000).toISOString();
  await ctx.db.from("oauth_states").delete().lte("created_at", cutoff);
  must(
    await ctx.db.from("oauth_states").insert({ state, user_id: userId, redirect_uri: redirectUri }),
    "save sign-in state",
  );
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
  }).toString();
  return { ok: true, url: url.toString() };
}

export async function gmailConnectFinish(
  ctx: Ctx,
  q: { state: string | null; code: string | null; error: string | null },
): Promise<{ ok: true; email: string } | { ok: false; message: string }> {
  if (!q.state) return { ok: false, message: "Missing sign-in state" };
  const st = await ctx.db.from("oauth_states").select("*").eq("state", q.state).maybeSingle();
  await ctx.db.from("oauth_states").delete().eq("state", q.state);
  if (!st.data)
    return { ok: false, message: "This sign-in link expired. Try Connect Gmail again." };
  if (ctx.now().getTime() - new Date(st.data.created_at).getTime() > STATE_TTL_MS)
    return { ok: false, message: "This sign-in link expired. Try Connect Gmail again." };
  if (q.error || !q.code)
    return { ok: false, message: `Google sign-in was cancelled (${q.error ?? "no code"})` };
  const owner = await ctx.db.rpc("has_role", { _user_id: st.data.user_id, _role: "admin" });
  if (owner.data !== true) return { ok: false, message: "Only the owner can connect the mailbox" };

  const tokenRes = await ctx.fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code: q.code,
      client_id: ctx.env["GMAIL_CLIENT_ID"] ?? "",
      client_secret: ctx.env["GMAIL_CLIENT_SECRET"] ?? "",
      redirect_uri: st.data.redirect_uri,
      grant_type: "authorization_code",
    }),
  });
  if (!tokenRes.ok) {
    const detail = (await tokenRes.text()).slice(0, 200);
    await setIntegrationStatus(ctx, "gmail", "error", `Google refused the sign-in: ${detail}`);
    return {
      ok: false,
      message: "Google refused the sign-in. Check the OAuth client's redirect URI.",
    };
  }
  const tok = (await tokenRes.json()) as {
    access_token: string;
    refresh_token?: string;
    scope?: string;
  };
  if (!tok.refresh_token)
    return {
      ok: false,
      message: "Google did not return offline access. Try again and allow access.",
    };
  const granted = (tok.scope ?? "").split(" ");
  if (!SCOPES.every((s) => granted.includes(s)))
    return { ok: false, message: "Please allow both sending and reading email when Google asks." };
  const prof = await ctx.fetch("https://gmail.googleapis.com/gmail/v1/users/me/profile", {
    headers: { authorization: `Bearer ${tok.access_token}` },
  });
  if (!prof.ok) return { ok: false, message: "Could not read the Gmail address for this account" };
  const email = ((await prof.json()) as { emailAddress: string }).emailAddress.toLowerCase();
  must(
    await ctx.db.from("channel_credentials").upsert(
      {
        provider: "gmail",
        account: email,
        secret: { refresh_token: tok.refresh_token },
        connected_by: st.data.user_id,
        updated_at: ctx.now().toISOString(),
      },
      { onConflict: "provider" },
    ),
    "save mailbox",
  );
  await setIntegrationStatus(ctx, "gmail", "connected", `Connected as ${email}`);
  return { ok: true, email };
}

/** Which mailbox sends: one connected with the button, or one set up by hand in secrets. */
export async function gmailConnection(
  ctx: Ctx,
): Promise<{ account: string | null; viaSecrets: boolean }> {
  const r = await ctx.db
    .from("channel_credentials")
    .select("account")
    .eq("provider", "gmail")
    .maybeSingle();
  if (r.data) return { account: r.data.account, viaSecrets: false };
  const manual = !!(ctx.env["GMAIL_REFRESH_TOKEN"] && ctx.env["GMAIL_SENDER"]);
  return { account: manual ? ctx.env["GMAIL_SENDER"]! : null, viaSecrets: manual };
}

export async function gmailDisconnect(ctx: Ctx): Promise<string> {
  const r = await ctx.db
    .from("channel_credentials")
    .select("secret")
    .eq("provider", "gmail")
    .maybeSingle();
  const token = (r.data?.secret as { refresh_token?: string } | undefined)?.refresh_token;
  if (token)
    await ctx
      .fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, {
        method: "POST",
      })
      .catch(() => null);
  must(await ctx.db.from("channel_credentials").delete().eq("provider", "gmail"), "remove mailbox");
  await setIntegrationStatus(ctx, "gmail", "not_configured", "Disconnected");
  return "Gmail disconnected";
}
