import { NextResponse } from "next/server";
import { listings } from "@/lib/listings";
import { getAppUrl, getStripe } from "@/lib/stripe";

export const runtime = "nodejs";

type CheckoutRequest = { machineId?: unknown; hours?: unknown };

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as CheckoutRequest;
    const machineId = typeof body.machineId === "string" ? body.machineId : "";
    const hours = typeof body.hours === "number" ? body.hours : Number(body.hours);
    const listing = listings.find((item) => item.id === machineId);

    if (!listing) return NextResponse.json({ error: "Machine listing not found." }, { status: 404 });
    if (process.env.STRIPE_SECRET_KEY?.startsWith("sk_live_") && process.env.ALLOW_DEMO_LIVE_CHECKOUT !== "true") {
      return NextResponse.json({ error: "Live checkout is disabled for demonstration inventory. Replace the listings before accepting live payments." }, { status: 409 });
    }
    if (!Number.isInteger(hours) || hours < 1 || hours > 168) {
      return NextResponse.json({ error: "Choose between 1 and 168 hours." }, { status: 400 });
    }

    const stripe = getStripe();
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      line_items: [{
        price_data: {
          currency: "usd",
          unit_amount: Math.round(listing.price * 100),
          product_data: {
            name: `${listing.name} compute reservation`,
            description: `${hours} hour${hours === 1 ? "" : "s"} · ${listing.region}`,
          },
        },
        quantity: hours,
      }],
      metadata: { machineId: listing.id, hours: String(hours), demoInventory: "true" },
      payment_intent_data: { metadata: { machineId: listing.id, hours: String(hours) } },
      success_url: `${getAppUrl()}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${getAppUrl()}/marketplace/machines/${listing.id}?checkout=cancelled`,
      billing_address_collection: "auto",
    });

    if (!session.url) return NextResponse.json({ error: "Stripe did not return a checkout URL." }, { status: 502 });
    return NextResponse.json({ url: session.url });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.startsWith("Stripe is not configured")) {
      return NextResponse.json({ error: "Checkout is not available right now." }, { status: 503 });
    }
    console.error("Checkout session failed", error);
    return NextResponse.json({ error: "Unable to create checkout session." }, { status: 500 });
  }
}
