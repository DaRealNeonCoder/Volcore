import { NextResponse } from "next/server";

export const runtime = "nodejs";

// Card checkout for the demonstration listings is turned off. Those listings have
// no machine behind them, so nothing is sold through this route. Keep it off until
// the listings are provider-backed and the fulfillment handoff exists.
export async function POST() {
  return NextResponse.json({ error: "Checkout is turned off." }, { status: 410 });
}
