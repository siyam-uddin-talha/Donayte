# Donayte payment plans

Read this file at the start of every project chat and review it before every change. Check [the approved plan](https://chatgpt.com/space/page_80f4f7b748cc819180b75e0147d5ba2c) and [the local checklist](CHECKLIST.md) for the first unfinished task. Follow the user's later decisions. Keep both checklists current and record verification before checking a box. If the Page is unavailable, note pending updates locally.

## Section 8 • Before coding and throughout the trial

- The user owns GitHub, Supabase and Stripe setup. The private GitHub repository must be shared with boichmaster5000 before any code is written. Work in the user's checkout. Commit small verified changes as you go. Do not create or share a repository on the user's behalf.
- Use the user's trial Supabase project and Stripe test mode only, with two connected test accounts, one per nonprofit. Use fictional data only. No real cards, live keys, real people or access to Donayte production resources.
- Never put keys in Git. Supply a .env.example with placeholders. Keep privileged keys on the server. Check staged files before committing.
- No hidden, obfuscated or auto-run code anywhere, including install scripts and editor tasks. Use npm with lifecycle scripts disabled. Run checks explicitly. Keep scheduled billing explicit and documented.
- The human contractor works Dec 21 and 22, 2026, 11 am to 7 pm Israel time, up to 16 paid hours. Stay on Google Meet with camera on and screen shared throughout the shift. No other work during those hours. Make up breaks at the end.
- Use your own AI tools and review every line. The contractor is responsible for the work. Donayte owns the code.
- Keep communication in writing. No Loom or video reports. The contractor sends an end-of-day Upwork update covering completed work, next steps and blockers. Raise uncertainties on Upwork, choose a fair answer when unspecified, document it and continue where possible. Do not send external messages on the user's behalf without permission.
- Deadline is Dec 22, 2026 at 8 pm Israel time. Be accurate about gaps and untested behavior. Record a real AI mistake and how it was caught for the README.

## Section 7 • Architecture and code review

- npm only. Use Vite, React 18, TypeScript, Tailwind, shadcn/ui, React Router 6 and TanStack Query. Use Supabase Postgres with Row Level Security (RLS), Edge Functions and Stripe Connect with @stripe/react-stripe-js.
- Keep plans, billing, refunds, reports and tests portable. Isolate replaceable sign-in, dashboard shell and card form. Keep these adapters simple. Use Supabase Auth for nonprofit sign-in and Supabase Cron for the billing job.
- Separate money logic from screens. The server calculates and validates every amount using whole integer cents. Never trust a browser amount. Bound concurrent and pending charges by the remaining balance. Verify provider messages and deduplicate retries.
- Every table requires a migration and RLS. Test authorization through the API. Identify payers by email within the nonprofit. Private payer links grant access only to the relevant plan.
- Keep every file within 500 lines. No console.log or dead code. Use reusable components and never hardcode a nonprofit or item into application logic.
- Self-host fonts. No Google Fonts requests. No em dashes in user-facing content. These are purchases. Never use “donate” or “donation” on product pages or issue a tax receipt.

## Decisions for this project

- Implement features 1 through 7 in order. Finish each with tests before starting the next. Prioritize correct money, tenant isolation, completed features, portable code, mobile usability and then speed.
- Payer cancellation stops all future automatic attempts including retries. Keep the balance payable manually via the same private link. Manual payments must not restart automatic charges. Keep refund-all and forgiveness distinct.
- Use Stripe Elements so raw card numbers never reach the server. Use a custom billing job. No Stripe Subscriptions, Invoices or Payment Links.
- Use fictional Good Table Soup Kitchen, Cooking Course, $1,200 and a $10 monthly minimum in fixtures and examples.
- Follow PDF section 6. Use a white background, #2563EB as the single brand blue and self-hosted Plus Jakarta Sans throughout. Preserve light mode, mobile-first checkout, item and price left and payment right on desktop, one column on phones and a continuously visible balance. Follow the design details in CHECKLIST.md.

- Allow separate signed purchases for the same item and email with distinct references. Reopening the original signed link must return its own started plan. Never grant plan access from email and reference alone.

## Form and layout conventions

Use React Hook Form with Zod and the shared Form and Field components for all forms, following the gym-management example. Keep card data in Stripe Elements. Check layouts from 320px through desktop, including validation errors and keyboard focus.

## Frontend structure

Follow the supaGrasp dashboard folder conventions with Vite and React Router 6. Keep route definitions and URL builders in src/routes, thin pages and providers in src/app, shells and navigation in src/layouts, and session hooks and guards in src/auth. Put screens in src/sections/<feature>/view with named exports through index.ts. Keep feature forms beside view, shared UI in src/components, and data queries and mutations in src/actions. Use src/* imports across folders.
