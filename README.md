# Donayte payment plans

Nonprofits can sell a fixed-price item through a shareable checkout. Payers can pay in full, pay part now and the rest monthly, start monthly payments today, or pay part now and return later. Each payer gets a private plan link without creating an account.

**Trial only.** Use fictional data, a separate Supabase project and Stripe Connect test accounts. Never use real cards or live keys.

## Handoff status

The seven features are implemented. The final frontend URL and the private repository still need verification. See the [implementation checklist](CHECKLIST.md) for the full test record.

| Area | Last verified result |
| --- | --- |
| Local checks | 25 automated tests and the Chrome regression passed. The production build, TypeScript unused-symbol checks and all seven Edge Function type checks passed. Vite reported a bundle-size warning. |
| Trial database | 10 migrations applied, zero pending. All 10 application tables have Row Level Security. Two confirmed users are linked to separate connected test accounts. |
| Stripe Connect | A $100 connected test charge had a $3 application fee. A separate $5 refund returned the $0.15 fee. One hosted decline generated one failed report, kept paid at zero and released the reservation after cancellation. |
| Scheduled billing | The worker collected one $100 test installment on simulated January 21, 2027. A repeat run collected nothing. The clock was restored to UTC. |
| Reports | The hosted demo receiver matched 21 unique events. Automatic retry recovered a failed delivery. Manual resend preserved the original event ID and payload. |

## Run locally

Use Node.js 22.22 or newer and npm. From the project root, install dependencies and create a local configuration file if needed.

```sh
npm ci --ignore-scripts
test -f .env || cp .env.example .env
```

Set the browser variables below, then run `npm run dev` and open the printed URL. Restart Vite after changing the environment. A local frontend uses the configured Supabase project, including its deployed functions.

| Browser build variable | Local fallback | Value |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | `SUPABASE_URL` | Trial project URL |
| `VITE_SUPABASE_ANON_KEY` | `SUPABASE_PUBLISHABLE_KEY` | Public Supabase key |
| `VITE_STRIPE_PUBLISHABLE_KEY` | `STRIPE_PUBLISHABLE_KEY` | Stripe test publishable key beginning with `pk_test_` |

Keep database credentials, deployment tokens, Stripe secret keys and worker secrets out of the frontend. Never give them a `VITE_` prefix.

### Try a purchase

1. Sign in at `/` as Good Table Soup Kitchen. In **Items**, create **Cooking Course** for $1,200 with a $10 monthly minimum and all four methods enabled.
2. Copy the item link. Open it in a private browser window to see the payer experience.
3. Select monthly payments and enter seven months. Check that six payments of $171.43 and one of $171.42 add up to $1,200. Use a Stripe test card.
4. After confirmation, save **Open my plan** privately. Check the paid amount, remaining balance and next payment against **Plans** in the dashboard.

## Publish the frontend

Set the three browser variables on the host before building. Run `npm ci --ignore-scripts` and `npm run build`. Publish only `dist/`. Configure an SPA fallback to `index.html` for application routes, including `/plans`, `/plans/:id`, `/pay/:id`, `/plan`, `/links`, `/reports` and `/receiver`. Preserve URL fragments when opening private links.

## Trial database

Set DIRECT_URL in .env to the same project's PostgreSQL direct or session pooler connection on port 5432. Percent-encode the password. The database scripts verify the host certificate using [Supabase's public CA](https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt). Keep one SUPABASE_URL entry.

1. Run `npm run db:check` to inspect migration status.
2. Review pending SQL in supabase/migrations. Add new numbered migrations rather than editing deployed files.
3. Run `npm run db:migrate` to apply pending files in order. The command records versions in supabase_migrations.schema_migrations and checks RLS before committing. It stops on untracked public tables in a fresh project or conflicting versions.
4. Repeat `npm run db:check` to confirm zero pending migrations. Edge Functions, scheduled jobs and user provisioning are separate steps.

Each nonprofit has one Supabase Auth email/password user. Provision an organizations row for each through the admin SQL editor. Use its Auth UUID for id, the fictional name for name and its unique test connected account ID for stripe_account. The first example is Good Table Soup Kitchen. Create Cooking Course for $1,200 with a $10 monthly minimum.

Deploy checkout, payer, billing, stripe-events, admin, reports and links from supabase/functions with the supplied config. Set `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` in the Edge Function environment. Use the signing secret for the connected-account test endpoint. The functions use Supabase's server-provided URL and service role key. Configure connected account test events for payment_intent.created, payment_intent.succeeded, payment_intent.payment_failed and payment_intent.canceled at `https://PROJECT_REF.supabase.co/functions/v1/stripe-events`. The public checkout recalculates the amount. The event endpoint verifies the raw Stripe signature before any write.

## Verify

- `npm test` uses the installed PostgreSQL tools initdb and pg_ctl on PATH. Run as a non-root user. Tests create disposable socket-only clusters, emulate Supabase roles and auth.uid(), and apply the real migrations. The Stripe SDK signs fictional events. No external charge is sent.
- `npm run test:ui` also needs local Chrome. The test runs Vite and headless Chrome, substitutes Auth and RPC HTTP responses backed by PostgreSQL, then checks item actions and checkout at desktop and phone sizes.
- Check Edge Function types with `node node_modules/deno/bin.cjs check --config supabase/functions/deno.json supabase/functions/*/index.ts` after npm install. Tests here used the npm-provided Deno binary.

## Boundaries and decisions

Signed links allow the same payer to buy the same item again with a different reference. References are trimmed and case-sensitive. After the first successful payment, reopening the original signed link returns its own plan. A newly generated link with the same item, email and reference cannot claim that plan. Ordinary checkout without a signed reference still allows one direct purchase per item and normalized email.

A repeated request reuses the same random checkout token and provider idempotency key. A different browser cannot resume another browser's pending checkout by knowing the email. After 22 hours the server refuses intent creation retries to avoid creating a second charge. Declines retain the reservation for another card. A confirmed Stripe cancellation releases an unpaid draft. An abandoned checkout can block repricing or deletion until reconciled. The billing worker checks up to five stale reservations per run after 22 hours of real time. It retrieves the intent on the matching connected test account, validates its metadata, amount, fee and currency, and records terminal results. It requests cancellation only for abandoned unconfirmed or incomplete intents. Processing payments and unknown or mismatched intents stay reserved. If the creation webhook never arrived, inspect Stripe and replay that event before releasing anything. Cross-device draft recovery is unavailable.

The created event binds the provider intent without changing paid totals. A manual decline queues a failed report and retains the intent for another card. For automatic payments the worker waits for confirmed cancellation before moving the retry date. Duplicate deliveries and late failures cannot move a paid balance.

Card installments must be at least $0.50. Checkout and term edits reject smaller final installments. Extra card payments must leave zero or at least $0.50. If an extra or offline payment would leave a tiny final installment, the preceding charge is reduced to leave $0.50. If the remaining schedule cannot be collected within those limits, automatic collection stops. The nonprofit can settle the exact balance offline or explicitly forgive it. No cents are silently written off.

The server recomputes USD amounts in cents. The last installment absorbs rounding. A successfully paid item stays locked. The connected test account receives the direct charge with a rounded 3% application fee.

### AI mistake caught by testing

One AI mistake was applying full-width input styles to visually hidden radio controls. The 375px browser test measured horizontal overflow. Excluding radios fixed it and the regression check now passes.

## Billing and private links

After checkout, use **Open my plan** and save the private link. The URL fragment holds the access token. Anyone holding this URL can manage that plan. Keep it private. Only the owning nonprofit and the backend can read it from the database.

The first automatic payment falls one calendar month after checkout in UTC. Short months use their last day, then billing returns to the original day. A failed attempt retries on days 3, 7 and 14 and then on the next billing date. That final attempt collects one installment. Another failure stops billing. Replacing a card retries a missed payment immediately unless paused. Resuming a paused plan schedules the next payment one month from resumption. Cancellation keeps the link usable for manual payments only. An exact balance from $0.50 to $4.99 can be paid in full by card.

### Schedule explicitly on the trial project

Redeploy the functions after applying migrations. Set a random private BILLING_SECRET in the Edge environment. Enable Supabase Cron and pg_net. Store the same secret in Vault as billing_secret and the full HTTPS billing function URL as billing_url. Run supabase/schedule.sql once to opt into a minute-by-minute worker. To disable, run `select cron.unschedule('donayte-billing');`. The worker only accepts Stripe test keys.

### Advance the trial calendar

Use an isolated trial database. This override affects **every nonprofit** in the database. The existing trial jobs run every minute. Changing the date can trigger test charges. Restoring the clock does not reverse payments or schedule changes.

Run each step separately in the SQL editor.

1. Before creating a monthly plan, run `update public.billing_clock set today = date '2027-01-31';`.
2. Complete checkout, then run `update public.billing_clock set today = date '2027-02-28';`. Wait for the next billing run and check the payment history.
3. For a declining test card, advance one date at a time to March 3, 7, 14 and 31. Wait for each attempt before moving forward. Confirm charging stops after the last failure and the balance stays open.
4. Always restore UTC, even after a failed test. Run `update public.billing_clock set today = null;` and confirm `select today from public.billing_clock;` returns null.

The override changes the billing date only. Retry leases and the 22-hour reservation cutoff use real elapsed time.

## Nonprofit dashboard

The dashboard uses the signed-in nonprofit's database permissions. The admin, reports and links functions validate the signed-in user before allowing nonprofit actions.

- **Plans** filters by payer, reference, item or status. Select a row to see the history, copy the private link or adjust the plan. A manual cancellation leaves the debt open. Forgiveness records the remaining amount as sponsored.
- **Adjustments** support cash, checks and bank transfers with no card fee. A single refund restores the balance. A previously paid-off plan reopens for manual payment. Refund all returns remaining card payments and application fees, leaves offline payments recorded and clears the debt. An interrupted refund blocks further billing. Retry the same operation to continue with the same Stripe idempotency keys. Investigate provider failures before retrying.
- **Links** creates a signed checkout for an active item. The server stores name, email, method and reference. The URL contains a signed identifier. The payer can choose another allowed method. After the first confirmed payment, the original link opens the same private plan. Treat it as confidential.
- To integrate a nonprofit form, send an authenticated POST to the links function with item UUID in `item` and an object `details` containing `name`, `email`, `reference` and `method` (full, monthly, split or later). Append the returned token after the hash in `/pay/ITEM_UUID#TOKEN`.

### Signed reports

Each plan event writes a report in the same database transaction. Reports default to the demo receiver. **Reports** lets the nonprofit save a destination, reveal its own signing secret, inspect messages and resend them. Use **Send due messages** to process queued deliveries manually. Open **Demo receiver** to inspect accepted messages.

For an external destination, configure REPORT_ORIGINS in the reports function environment with comma-separated approved HTTPS origins, including scheme and no trailing slash. Redirects are disabled. Each nonprofit chooses its endpoint on an approved origin. Queued deliveries and replays go to the current endpoint. Verify the X-Donayte-Signature header as base64 HMAC-SHA256 over the exact request body with the nonprofit's UTF-8 secret. Deduplicate on id. All monetary values are integer USD cents. A 2xx response acknowledges delivery. Retry delays double from one minute up to 1,024 minutes. An explicit resend keeps the original ID.

For background delivery, set the Vault secret reports_url to the full reports Edge Function endpoint. Use the same billing_secret as the billing worker. Run supabase/reports-schedule.sql explicitly once after deployment. Disable with `select cron.unschedule('donayte-reports');`.

## Optional Stripe test transactions

These commands create records in Stripe test mode. Use the local test keys and unique connected account suffixes.

### Platform and direct charges

Run `node --env-file=.env --experimental-strip-types tests/stripe-platform.mjs` with test-only STRIPE_SECRET_KEY and STRIPE_PUBLISHABLE_KEY. This explicitly creates a $100 test payment on the platform via Chrome and Stripe Elements. A local adapter races 50 database reservations and reconciles the single winning charge directly. It does not test Connect fees or the deployed webhook. The frontend accepts STRIPE_PUBLISHABLE_KEY or VITE_STRIPE_PUBLISHABLE_KEY.

Append `--connect` to the platform smoke test command for the direct charge test. Set TEST_ACCOUNT_SUFFIX to the final characters of the target test account ID. This uses the checkout service and verifies the Stripe application fee separately from hosted webhook delivery.

### Two-account isolation

Run `node --env-file=.env --experimental-strip-types tests/connect-isolation.mjs FIRST_SUFFIX SECOND_SUFFIX` with two distinct, unique connected test account ID suffixes. Each run makes one $5 test charge per account. It uses Stripe test APIs, disposable PostgreSQL and locally signed events. It checks both directions with a shared fictional payer email.

### Integration test

Run `node --env-file=.env --experimental-strip-types tests/phase2-stripe.mjs ACCOUNT_SUFFIX` with a unique connected test account suffix. It uses Chrome, local PostgreSQL and a local adapter for the Edge handlers. A successful run creates four Stripe test payments totaling $50, including a scheduled off-session charge. The ordinary npm tests simulate declines, lost responses and retries.

### Refund and fee reversal

Run `node --env-file=.env --experimental-strip-types tests/stripe-refund.mjs ACCOUNT_SUFFIX` to create and refund a new $5 Stripe test charge. The check verifies that the platform returned the $0.15 fee.
