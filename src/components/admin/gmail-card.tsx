/** Connect the owner's Gmail with Google's sign-in, so outreach is sent from their own mailbox. */
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Mail } from "lucide-react";
import {
  disconnectGmail,
  getGmailConnection,
  startGmailConnect,
} from "@/lib/outreach/admin.functions";
import { Badge, btn, Card, Notice, useAction } from "./kit";

export function GmailCard() {
  const q = useQuery({ queryKey: ["gmail"], queryFn: () => getGmailConnection() });
  const { run, busy, view } = useAction();
  const [returned, setReturned] = useState<{ ok: boolean; reason: string | null } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const origin = typeof window !== "undefined" ? window.location.origin : "";

  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const g = p.get("gmail");
    if (!g) return;
    setReturned({ ok: g === "connected", reason: p.get("reason") });
    p.delete("gmail");
    p.delete("reason");
    const rest = p.toString();
    window.history.replaceState(null, "", window.location.pathname + (rest ? `?${rest}` : ""));
  }, []);

  async function connect() {
    setFailed(null);
    const r = await startGmailConnect({ data: { origin: window.location.origin } }).catch(
      (e: Error) => ({ ok: false as const, message: e.message }),
    );
    if (r.ok) window.location.assign(r.url);
    else setFailed(r.message);
  }

  const account = q.data?.account;
  return (
    <Card
      title={
        <span className="flex items-center gap-2">
          <Mail className="h-4 w-4 text-primary" /> Your email
        </span>
      }
      action={account ? <Badge tone="green">Connected</Badge> : <Badge>Not connected</Badge>}
    >
      {returned?.ok && (
        <Notice tone="ok">
          Gmail connected. Outreach will be sent from {account ?? "your mailbox"}.
        </Notice>
      )}
      {returned && !returned.ok && (
        <Notice tone="error">Gmail wasn't connected. {returned.reason ?? ""}</Notice>
      )}
      {account ? (
        <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
          <span>
            Sending from <strong>{account}</strong>
            {q.data?.viaSecrets && " (set in the app's secrets)"}
          </span>
          {!q.data?.viaSecrets && (
            <button
              className={btn.outline}
              disabled={!!busy}
              onClick={() => run("gmail-off", () => disconnectGmail())}
            >
              Disconnect
            </button>
          )}
        </div>
      ) : (
        <div className="mt-2 space-y-3 text-sm">
          <p className="text-muted-foreground">
            Sign in with Google so the agents send from your own Gmail and see replies. Nothing is
            sent until you switch agents on, and the rules for approvals still apply.
          </p>
          <button className={btn.primary} onClick={connect}>
            <Mail className="h-4 w-4" /> Connect Gmail
          </button>
          {failed && <Notice tone="warn">{failed}</Notice>}
          <details className="rounded-xl bg-muted p-3 text-xs">
            <summary className="cursor-pointer font-semibold">
              One-time Google setup (about 10 minutes)
            </summary>
            <ol className="mt-2 list-decimal space-y-1 pl-4">
              <li>In Google Cloud Console, create a project and enable the Gmail API.</li>
              <li>Set up the OAuth consent screen (External) and add yourself as a test user.</li>
              <li>
                Create an OAuth client ID of type "Web application" with this redirect URI:{" "}
                <code className="break-all">{origin}/api/oauth/google/callback</code>
              </li>
              <li>
                Add its ID and secret to the app's secrets as <code>GMAIL_CLIENT_ID</code> and{" "}
                <code>GMAIL_CLIENT_SECRET</code>, then press Connect Gmail.
              </li>
            </ol>
          </details>
        </div>
      )}
      {view && <div className="mt-3">{view}</div>}
    </Card>
  );
}
