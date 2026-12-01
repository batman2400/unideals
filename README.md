# Uni Deals — Website

Web client, Vercel crawler/SEO layer, and shared Supabase Edge Functions and SQL definitions for [Uni Deals](https://www.unideals.co). Shares a single Supabase backend (Auth, Postgres, RLS/RPCs, Storage, Edge Functions) with the companion Expo mobile app (`../unideals-app`).

## Architecture

- **Frontend (`src/`)**: Vite 8 + React 19 SPA (`react-router-dom`, Tailwind CSS, `react-helmet-async`, `@supabase/supabase-js`).
- **Vercel Edge & Serverless (`middleware.js`, `api/*.js`, `vercel.json`)**:
  - `middleware.js`: Canonical host redirect (`unideals-nine.vercel.app` -> `https://www.unideals.co`), legacy path redirects (`/faq` -> `/support`, `/brands/:slug` -> `/brand/:slug`), Edge existence checks with a 2s `AbortController` timeout on `/deals/:id` and `/perks/:id`, and bot routing for `/`.
  - `api/*-og-proxy.js` & `api/sitemap.js`: Crawler pre-rendered HTML with OpenGraph, Twitter Cards, and JSON-LD (`Offer`/`Product`, `Event`, `BlogPosting`, `CollectionPage`, `BreadcrumbList`, `FAQPage`).
  - `vercel.json`: SPA rewrites, bot user-agent rewrites, `/.env*` 404 redirects, security headers (`Permissions-Policy: camera=(self)` for the partner QR scanner), and an active `Content-Security-Policy` tailored for the static Vite SPA + GA4/Clarity.
- **Shared Supabase Backend (`supabase/`, `supabase_*.sql`)**:
  - `unideals` hosts `send-verification-otp`, `delete-account`, `send-inquiry-notification`, and `send-event-approved` (`send-verification-rejected` is legacy/superseded by `notify-review-emails`).
  - `../unideals-app` hosts Database Webhook Edge Functions `notify-students` (`deals`/`events`) and `notify-review-emails` (`manual_verifications`/`brands`).

## Product & Security Invariants

1. **Partner deals need no admin approval**: Partner-created deals insert `status: "approved"` (live immediately, or shown as Coming Soon with redemption blocked until `start_time`). Partners can toggle their own deals between `approved` and `paused`.
2. **Admin moderation stays on**: Student/club **events** (`status: "pending"`), **brand applications** (`status: "pending"`), and **manual/school student ID verifications** (`status: "pending"`).
3. **Student verification paths**:
   - **University email OTP** (`supabase_otp_direct_verify.sql`): Verifies immediately once the OTP matches an allowed institute domain.
   - **Manual / school ID upload** (`supabase_student_verification_admin_gate.sql`): Private `verification-documents` bucket reviewed by admins via 300s signed URLs.
   - Both verification paths expire after **12 months** (`student_verification_is_current()`).
4. **Transactional mail**: `From` is `Uni Deals <support@updates.unideals.co>` (send-only); `Reply-To` and human support contact is `unideals.lk@gmail.com`.
5. **Cross-client deal code compatibility**: Online promo codes are revealed on demand via `reveal_online_deal_code(BIGINT)`. `get_public_deal_by_id(BIGINT)` keeps returning `redemption_code` to verified students until `supabase_reveal_deal_code_cutover.sql` is applied **after** both Google Play Store and Apple App Store (`id6818631055`) builds using `reveal_online_deal_code` are live.

## Shared SQL Migration Order

- **Current parity + security health**: Apply [`supabase_shared_health_and_offers.sql`](supabase_shared_health_and_offers.sql) in the shared Supabase SQL Editor. It safely adds structured offer columns (`min_spend`, `sale_extra_percent`, `freebie_kind`, `offpeak_days`, `offpeak_start`, `offpeak_end`), store/event location columns, `inquiries.notified_at`, reconciles partner pause triggers, updates `get_public_deals` / `get_public_deal_by_id` / `submit_pending_event` backward-compatibly, enforces 12-month verification on online reveals/events, and rate-limits `copy`/`click_through` in `log_online_code_event`.
- **Store cutover (held until BOTH stores ship)**: Apply [`supabase_reveal_deal_code_cutover.sql`](supabase_reveal_deal_code_cutover.sql) once only after both Google Play Store and Apple App Store updates call `reveal_online_deal_code`.

## Commands

```bash
npm run dev    # Start local Vite dev server
npm test       # Run unit tests (tests/unit/*.test.mjs)
npm run build  # Build production bundle + dist/404.html
```

Historical implementation plans (`WEBSITE_PARITY_PLAN.md`, `LAUNCH_HARDENING_PLAYBOOK.md`) are archived under `docs/archive/`, and one-off diagnostic scripts live in `scripts/diagnostics/`. See [`REMAINING_WORK.md`](REMAINING_WORK.md) for remaining external deployment and verification steps.
