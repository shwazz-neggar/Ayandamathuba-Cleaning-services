/**
 * Scheduler authentication: `Authorization: Bearer <CRON_SECRET>`. LOVABLE_CRON_SECRET is
 * accepted as an older name. Compares SHA-256 digests in constant time.
 */
import type { Env } from "./ctx.server";

export function cronSecret(env: Env): string | undefined {
  return env["CRON_SECRET"] || env["LOVABLE_CRON_SECRET"] || undefined;
}

export async function checkCronRequest(env: Env, request: Request): Promise<Response | null> {
  const secrets = [
    env["CRON_SECRET"],
    env["LOVABLE_CRON_SECRET"],
    env["LOVABLE_CRON_SECRET_PREVIOUS"],
  ].filter((s): s is string => !!s);
  if (!secrets.length) return new Response("CRON_SECRET is not set", { status: 503 });
  const token = /^Bearer ([^\s,]+)$/.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token) return new Response("Unauthorized", { status: 401 });
  const digest = async (v: string) =>
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v)));
  const given = await digest(token);
  let ok = false;
  for (const s of secrets) {
    const want = await digest(s);
    let d = 0;
    for (let i = 0; i < want.length; i++) d |= want[i]! ^ given[i]!;
    ok = ok || d === 0;
  }
  return ok ? null : new Response("Unauthorized", { status: 401 });
}
