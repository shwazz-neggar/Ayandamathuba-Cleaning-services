<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- Public enquiries are written only via the `submit_enquiry` security-definer RPC; anon has no table access, so private client data is never publicly readable.
- Admin access is checked with `has_role()` against `user_roles`, never via client state.
- Portfolio entries use the shared typed content model with optional asset pointers and external links; all public previews consume that model so statuses and images remain consistent.
- Outreach agents (see `docs/WISDOMCORP_OUTREACH.md`): every outbound message goes through `queueOutbound()` in `src/server/outreach/messaging.server.ts`, which applies the hard guardrails in `src/lib/outreach/policy.ts` (opt-outs, consent-first countries, channel rules, banned claims, price floor, approvals). Never send through a channel adapter directly, and never move these rules into prompts, settings or the database.
- API keys are read only in `*.server.ts` files; `*.functions.ts` and route files are bundled for the browser, so they import server modules dynamically inside handlers and re-check `has_role()` on the server.
- The first admin is claimed only through the `claimAdmin` server function with the `ADMIN_SETUP_CODE` secret (`claim_first_admin(uuid)` is service-role only).
- Team permissions: positions (owner, manager, sales, finance, viewer) are enforced by `team_can(uid, area)` in RLS and by `requireArea()`/`teamCtx()` on the server. Never gate access only in the UI. Only the owner approves deals, out-of-limit discounts, quotes, contracts, refunds and disputes (`requireApprovalRight`).
- Personal assistants (`src/server/outreach/assistant.server.ts`) act only through their tools, and each tool re-checks the caller's position when it runs. Never give an assistant a tool that sends messages directly. Outbound messages still go through `queueOutbound()`.
- Money is always shown in its own currency with `money()` from `src/lib/outreach/markets.ts`. Convert to the base currency before adding amounts together.
