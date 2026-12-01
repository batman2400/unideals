# Remaining Work — Website & Shared Supabase

All website code changes (legal parity, `/delete-account`, structured offer terms, store/online event locations, Edge Function hardening, crawler SEO/OG fixes, and deterministic unit tests) are in the repository. Only the external Supabase, store-rollout, and post-launch verification steps below remain.

For architecture and invariants, see [`README.md`](README.md). Mobile store release tasks live in `../unideals-app/`.

---

## 1. Apply Now (Shared Supabase — Safe for Existing Mobile Store Builds)

- [x] **Run [`supabase_shared_health_and_offers.sql`](supabase_shared_health_and_offers.sql)** against the linked project. The four `deals` columns (`location_name`, `min_spend`, `sale_extra_percent`, `offpeak_days`) are present, and `events.approval_notified_at` is applied.
  - Adds missing `deals` structured-offer & location columns, `events.location_address` / `is_online` / `approval_notified_at`, `user_roles.verified_at`, and `inquiries.notified_at`.
  - Reconciles `guard_partner_deal_updates` + `enforce_deal_status_moderation` so partners can pause/activate their own deals (`approved <-> paused`).
  - Rebuilds `get_public_deals()`, pre-cutover `get_public_deal_by_id()`, and 14-arg `submit_pending_event()` while preserving `redemption_code` on deal load for live Android/iOS store builds.
  - Enforces `student_verification_is_current()` on `reveal_online_deal_code` and `log_online_code_event`, and adds per-user rate limits on `copy`/`click_through`.
- [x] **Deploy updated Edge Functions** from `unideals` (`send-event-approved` includes the `approval_notified_at` claim):
  ```bash
  npx supabase functions deploy send-event-approved
  npx supabase functions deploy send-inquiry-notification
  ```
- [x] **Database Webhooks** (`supabase_functions.http_request()` with the same `Authorization` header as the existing review-email hook): `public.inquiries` `INSERT` -> `send-inquiry-notification`, and `public.events` `UPDATE` -> `send-event-approved`. Both triggers are enabled. `inquiries.notified_at` and `events.approval_notified_at` keep the website invoke and the webhook from sending two emails. `public.manual_verifications` insert/update -> `notify-review-emails` is enabled.

---

## 2. Hold Until Both App Stores Ship

- [ ] **Do NOT run [`supabase_reveal_deal_code_cutover.sql`](supabase_reveal_deal_code_cutover.sql)** until **BOTH** of these are live and verified:
  1. Google Play Store release calling `reveal_online_deal_code` reveals an online deal code cleanly.
  2. Apple App Store release (`id6818631055`) calling `reveal_online_deal_code` reveals an online deal code cleanly.
- [ ] Once both stores are live, run [`supabase_reveal_deal_code_cutover.sql`](supabase_reveal_deal_code_cutover.sql) **once** in the Supabase SQL Editor (it stops returning `redemption_code` to students in `get_public_deal_by_id()` while preserving all 25 deal, location, and structured-offer columns).

---

## 3. Production & Post-Launch Verification

- [ ] **Vercel Production Env**: Verify `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_GA_MEASUREMENT_ID`, and `VITE_CLARITY_PROJECT_ID` are set for Production & Preview so `middleware.js` returns HTTP 404 for unknown deal/perk IDs and telemetry runs.
- [ ] **Crawler & Schema Checks**: Run Screaming Frog (with a bot User-Agent) and Google Rich Results on a live deal URL and blog URL after deploy.
- [ ] **Security & CWV**: Run Lighthouse / Search Console CWV and staging abuse checks after cutover (`get_public_deal_by_id` returns `null` code for students; `reveal_online_deal_code` enforces 12-month verification and rate limits; unauthenticated calls to `send-event-approved` / forged `send-inquiry-notification` payloads return `401`/`404`).
