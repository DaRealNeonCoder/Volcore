# Volcore

Volcore is a Next.js compute marketplace interface with a Vercel-ready Stripe Checkout flow.

## What is live

- Public marketplace browsing, search, filters, sorting, and machine detail pages.
- Server-created Stripe Checkout Sessions for hourly machine reservations.
- Stripe webhook handling for completed and failed Checkout Sessions.
- A payment success page that reads the Checkout Session server-side.
- Telemetry remains intentionally unimplemented until a real compute provider is connected.

The listings in `lib/listings.ts` are still deterministic demonstration inventory. Replace them with provider-backed inventory before accepting live payments. Stripe test mode is the safe way to validate the integration while the compute provider is being connected.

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

Live Stripe keys are blocked for the current demonstration listings unless `ALLOW_DEMO_LIVE_CHECKOUT=true` is explicitly set. Leave that flag `false` until `lib/listings.ts` contains real, provider-backed inventory and the fulfillment handoff is ready.

The checkout route is:

```text
POST /api/checkout
{ "machineId": "atlas-a100", "hours": 1 }
```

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
