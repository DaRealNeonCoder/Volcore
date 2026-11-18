# Volcore

Volcore is a Next.js compute marketplace interface with a Vercel-ready Stripe Checkout flow.

## What is live

- Marketplace browsing, search, filters and sorting over the machines that are online on the coordination server (`VOLCORE_SERVER_URL`), with each machine's detail page.
- Signed-in workspace (Google sign-in): run jobs on a chosen or automatically placed machine, see credits and billing, job history and usage, and download a job's output files.
- Favorites saved to the account (stored on the coordination server, not in the browser).
- Machines: link a machine from the Volcore Host app with its one-time code, then see its status, completed jobs and earnings. Unlink from the same page.
- Card checkout is turned off. `POST /api/checkout` returns 410 and no Stripe session is created.
- Stripe webhook handling for completed and failed Checkout Sessions, and a payment success page that reads the Checkout Session server-side.
- Payout setup (Stripe Connect) happens in the desktop app, not on the website.

Credits are added by an operator for now. There is no card top-up yet.

## Local setup

```bash
npm install
copy .env.example .env.local
npm run dev
```

Set `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, and `NEXT_PUBLIC_APP_URL` in `.env.local`. Google OAuth should use this callback URL during local development:

```text
http://localhost:3000/api/auth/callback/google
```

For local webhook testing, use Stripe CLI to forward events to:

```text
http://localhost:3000/api/stripe/webhook
```

Card checkout is turned off. `POST /api/checkout` returns 410 and creates no Stripe session. Compute is paid with credits that an operator grants until card payment is enabled.

## Vercel deployment

This is a standard Next.js App Router project and can be imported into Vercel without a custom server. Set the Vercel project's **Root Directory** to `website`, then add the same environment variables in the Vercel project settings, set `NEXT_PUBLIC_APP_URL` to the deployed HTTPS URL, and configure the Stripe webhook endpoint as:

```text
https://your-domain.example/api/stripe/webhook
```

Use the Vercel deployment for the web app. A paid reservation is not itself a compute workload: connecting the webhook to an actual provider/deployment service is the remaining integration boundary. The webhook is deliberately the handoff point, rather than treating a browser redirect as fulfillment.

## Checks

```bash
npm run typecheck
npm run build
```
