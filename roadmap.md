# WisdomCorp roadmap

- [x] Current request: Showcase Kilimanjaro Herb concept and Sntcraft website; use both as layout inspiration while retaining WisdomCorp branding

- [x] Phase 1: Public site (home, services, portfolio, pricing, process, legal), brand emblem, responsive design
- [x] Enquiry form saving to database with reference + duplicate protection; POPIA request form
- [x] Phase 2: Admin sign-in + first-admin setup (ADMIN_SETUP_CODE), dashboard, enquiries
- [ ] Admin-configurable pricing packages and portfolio projects (with screenshot upload)
- [ ] Admin notification on new enquiry (owner alerts are emailed once Gmail is connected; enquiry trigger still to add)
- [ ] Phase 3: Projects, milestones, configurable contracts from SA template, preview, PDF download
- [ ] Phase 4: Secure contract links, e-signing (email code verification), versioning, locking, audit trail
- [ ] Phase 5: Client portal, payment records, sitemap, final testing
- [ ] Business details (registered name, contact email, address) — waiting on owner

## AI client-acquisition system (docs/WISDOMCORP_OUTREACH.md)

- [x] Database: CRM, conversations, approvals, quotes/invoices/payments, job queue, notifications, strategies (RLS admin-only)
- [x] Agents: DOOM (planning, reports, reviews), ZOE (discovery + research + scoring), JONES (pricing, quotes, invoices), AXL (first touch, follow-ups), JJ (replies, negotiation, escalation)
- [x] Guardrails in code: opt-outs, POPIA consent-first rules, channel rules, banned claims, price floor, approvals in every mode
- [x] Channels: Gmail API, WhatsApp Cloud API, Messenger/Instagram Send API + signed webhook
- [x] Command Centre UI: dashboard, approvals, inbox, CRM list/pipeline/detail, finance, agents, enquiries, notifications, settings
- [x] Tests: SQL constraints, pure logic, engine end-to-end on Postgres, admin page rendering
- [ ] Owner to add secrets (see docs) and schedule the cron call
- [ ] PDF quotes/invoices; push notifications to phone (currently browser + email alerts)
