# WisdomCorp AI Client-Acquisition System

The owner's **Command Centre** lives at `/admin` on the existing WisdomCorp site. Five agents share one database and one job queue:

| Agent | Role | What it actually does in code |
|---|---|---|
| **DOOM** | Strategy & operations | Plans each scheduler tick (discovery, research, pricing, first touches within the daily limit, follow-ups due); writes the daily report; weekly review that *proposes* strategy changes for you to activate; coordinates JONES when a client is ready to buy |
| **ZOE** | Lead research | Finds businesses via Google Places, checks their website (HTTPS, mobile viewport, copyright year, old HTML), finds a public email, scores 1–100 with written reasons, and labels size as an *estimate* from review counts — never revenue |
| **AXL** | Outreach | Picks a channel that is both permitted and connected, drafts a personalised first message or follow-up (AI or template), always with an opt-out line |
| **JJ** | Replies & negotiation | Reads the whole conversation, detects intent, drafts replies, handles price objections within your floor, and escalates legal/complaint/refund/contract/unusual messages to you |
| **JONES** | Finance | Prices each lead (recommended price, minimum, estimated cost, expected profit, confidence, reason), drafts quotes for approval, creates invoices from accepted quotes, and records payments only when you confirm them |

## How the pieces fit

```
cron (every 5 min) ──► /api/cron/tick ──► DOOM plans ──► jobs table ──► agent handlers
Meta webhook ───────► /api/webhooks/meta ─┐                               │
Gmail polling (in tick) ──────────────────┴► inbound messages ──► JJ ─────┤
                                                                          ▼
                     guardrails (policy.ts) ──► approval queue or send ──► Gmail / WhatsApp / Messenger / Instagram
```

- **Runtime**: TanStack Start on Cloudflare Workers (Lovable's stack). Workers can't run long processes, so all background work goes through a Postgres job queue (`jobs`, `claim_jobs()` with `skip locked`), with retries (exponential backoff), dead-lettering with an owner alert, and duplicate prevention via dedupe keys.
- **Security**: every new table has RLS that allows admins only (`has_role(auth.uid(),'admin')`). Server functions re-check the admin role on the server. API keys exist only as Lovable Cloud secrets read in `*.server.ts` files; a build check confirmed no key names or API hosts appear in the browser bundle.
- **First admin**: sign up at `/admin`, then enter the `ADMIN_SETUP_CODE` secret. This works once; a stranger who signs up first cannot become admin without the code.

## Operating modes

| Mode | Agents run on schedule | Routine messages | Always needs your approval |
|---|---|---|---|
| Manual | No — only when you press **Run now** | Approval | High-value deals, discounts beyond your limit, contracts, refunds, disputes, legal/complaints, unusual requests, every quote |
| Supervised | Yes | Approval | Same |
| Autonomous | Yes | Sent automatically | Same |

The approval rules, opt-out handling and honesty rules are **code**, not settings or prompts (`src/lib/outreach/policy.ts` and `HARD_RULES` in `agents.server.ts`). Agents' strategy proposals can only add guidance *below* those rules, and only after you activate them.

## Built-in compliance and honesty

- **Opt-outs**: "STOP", "unsubscribe", "remove me" and similar instantly add every address of that contact to a do-not-contact list, withdraw queued messages and close the lead. The AI cannot override this.
- **POPIA / GDPR-style countries** (ZA, UK, EU, …): one polite message *asking* whether they would like information, and no unanswered follow-ups. Other countries: up to your follow-up limit.
- **Platform rules**: WhatsApp needs prior opt-in (or the contact messaging first) and an approved template outside the 24-hour window. Messenger and Instagram allow replies only, within 24 hours. In practice, **cold outreach is email-only**.
- **Content checks** on every outbound message: no guarantees, ranking or revenue promises, invented testimonials or awards, pressure tactics, or prices below your floor. A message that fails these checks goes to approval.
- **Facts**: agents may only cite the approved services, price list and portfolio (with its concept/demo labels) from `src/lib/content.ts`.
- **Quiet hours** (default 18:00–08:00 Johannesburg) delay outreach, but not replies.
- **No spending without permission**: the system never buys anything. The only paid calls are to APIs whose keys *you* add (Anthropic, Google Places), and every call is logged with an estimated cost on the Agents page.

## What works now vs what needs credentials

| Feature | Without any keys | Needs |
|---|---|---|
| Command Centre UI, CRM (list, pipeline, editable detail), approvals, finance, notifications, settings, enquiry → lead | ✅ | Supabase (already connected in Lovable) |
| Manual leads, pricing engine, quotes, invoices, payment recording | ✅ | — |
| Rule-based scoring, templates and intent detection | ✅ | — |
| AI drafting, intent reading, research summaries, weekly strategy proposals | Templates/rules used instead | `ANTHROPIC_API_KEY` |
| Automatic lead discovery | Add leads manually or convert enquiries | `GOOGLE_PLACES_API_KEY` |
| Email outreach, reading replies, owner alert emails | Messages wait in approvals; they cannot be sent | `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN`, `GMAIL_SENDER` |
| WhatsApp | — | `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `META_APP_SECRET`, `META_VERIFY_TOKEN` (+ `WHATSAPP_TEMPLATE_NAME` for messages outside 24h) |
| Messenger / Instagram replies | — | `META_PAGE_ACCESS_TOKEN`, `META_PAGE_ID`, `META_APP_SECRET`, `META_VERIFY_TOKEN` |
| Scheduled runs | Use the **Run agents now** button | `LOVABLE_CRON_SECRET` plus a scheduled POST |
| Becoming admin | — | `ADMIN_SETUP_CODE` (any long random string you choose) |

The **Command Centre → Integrations** panel shows which secrets are missing and has a free **Test** button for Gmail, WhatsApp, Meta and Claude. A channel that isn't configured is never used or reported as connected.

## Setup

1. **Merge into Lovable.** Connect the Lovable project to GitHub (Lovable → GitHub → Connect), then merge branch `claude/wisdomcorp-ai-sales-agents-5w45mz` into the connected branch. Lovable then applies `drizzle/migrations/0001_outreach_system.sql` and regenerates `src/integrations/supabase/types.ts`.
2. **Add secrets** in Lovable Cloud → Secrets. At minimum, add `ADMIN_SETUP_CODE`.
3. **Claim admin.** Open `/admin`, create your account, confirm your email if asked, sign in, then enter the setup code.
4. **Configure the Command Centre**: cities, industries, services, limits, sender name, owner email, website URL and payment instructions. Review the price list: hours × your hourly cost × (1 + margin) should sit below the list price, otherwise JONES flags it.
5. **Schedule the tick.** Every 5 minutes, POST to `https://<your-domain>/api/cron/tick` with the header `Authorization: Bearer <LOVABLE_CRON_SECRET>`, using Lovable Cloud's scheduler or any cron service.
6. Start in **Supervised** mode, switch agents on, and approve messages until you trust the drafts.

### Getting the credentials (free tiers where available)

- **Claude**: create a key at console.anthropic.com → `ANTHROPIC_API_KEY`. Opus 5.5 is the default for best judgement; Sonnet 5.5 or Haiku 5.5 cost less (Command Centre → AI model).
- **Google Places**: in Google Cloud, enable **Places API (New)**, create an API key restricted to that API → `GOOGLE_PLACES_API_KEY`. Google Maps Platform bills per request beyond its monthly free allowance, so **set a daily quota cap and a budget alert** in Google Cloud to make sure nothing is spent beyond what you intend.
- **Gmail**:
  1. In Google Cloud, enable the Gmail API.
  2. Set up an OAuth consent screen and add yourself as a user.
  3. Create a *Web application* OAuth client with redirect URI `https://developers.google.com/oauthplayground`.
  4. In the OAuth Playground, choose "Use your own OAuth credentials", authorise the scopes `https://www.googleapis.com/auth/gmail.send` and `https://www.googleapis.com/auth/gmail.readonly`, and exchange the code for a refresh token.
  5. Set `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN`, and `GMAIL_SENDER` (the address you authorised).

  Refresh tokens for apps left in **Testing** status expire after 7 days. Set the consent screen's publishing status to *In production*; for your own account you can accept the "unverified app" warning.
- **WhatsApp Cloud API** (Meta for Developers → your app → WhatsApp):
  1. Take the phone number ID and a permanent System User token, and set them as `WHATSAPP_PHONE_NUMBER_ID` and `WHATSAPP_TOKEN`.
  2. Set the webhook callback to `https://<your-domain>/api/webhooks/meta`, with a verify token you choose (also set it as `META_VERIFY_TOKEN`), and subscribe to `messages`.
  3. Set `META_APP_SECRET` from App settings → Basic.
  4. Create and get approval for a utility/marketing template for business-initiated messages, and set its name as `WHATSAPP_TEMPLATE_NAME`.
- **Messenger / Instagram**: in the same Meta app, add Messenger (and Instagram), set a Page access token and the Page ID, subscribe the page to `messages`, and use the same webhook URL.

## Files

| Path | Purpose |
|---|---|
| `drizzle/migrations/0001_outreach_system.sql` | All tables, constraints, RLS, `claim_jobs`, `claim_first_admin`, invoice payment trigger, seeded price list |
| `src/lib/outreach/*.ts` | Pure logic: scoring, pricing, intent rules, policy/guardrails, normalisation, approved facts |
| `src/server/outreach/*.server.ts` | Engine: agents, messaging pipeline, channels, research, LLM, queue, scheduler, metrics, webhook, owner actions |
| `src/lib/outreach/admin.functions.ts` | Authenticated, admin-checked server functions for the UI |
| `src/routes/admin/*` | Command Centre UI |
| `src/routes/api/cron/tick.ts`, `src/routes/api/webhooks/meta.ts` | Scheduler and Meta webhook endpoints |

## Testing

```bash
bun run test                                  # pure logic + admin page rendering
PGHOST=… PGPORT=… PGUSER=… bun run test       # also runs the engine end-to-end against real Postgres
PGHOST=… PGPORT=… PGUSER=… bash scripts/sql-tests/run.sh  # migration constraints, RLS, queue, triggers
```

The engine tests run the real agent code against a real Postgres database with the real migrations applied. Only Google, Gmail, websites and Anthropic are simulated, via an injected `fetch`. They cover:

- discovery dedupe;
- manual, supervised and autonomous behaviour;
- POPIA wording and no follow-ups;
- Gmail send and receive, including ignoring private mail;
- opt-out suppression;
- legal escalation overriding the AI;
- discount-floor approval;
- quote approval and sending;
- payments marking deals won;
- the signed Meta webhook;
- the admin setup code;
- job retry and dead-lettering.

## Known limitations / next steps

- Quotes and invoices are sent as text (with a "copy invoice text" button); PDF generation is not built yet.
- Alerts reach you as browser notifications while the Command Centre is open and as Gmail emails for high-priority items. Native mobile push notifications are not built.
- Facebook/Instagram business *discovery* is not offered by any official API, so it isn't attempted. Social links are taken from the business's own website.
- Gmail is polled every 5 minutes, not pushed, because Gmail push needs Google Pub/Sub.
