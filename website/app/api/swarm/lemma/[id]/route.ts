import { fetchPequalnpLemma, fetchRandomSmallLemma } from "@/lib/pequalnp";

export const dynamic = "force-dynamic";
const noStore = { "cache-control": "no-store" };

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const lemma = id === "random" ? await fetchRandomSmallLemma() : await fetchPequalnpLemma(id);
    if (!lemma) {
      return Response.json({ error: "Lemma not found." }, { status: 404, headers: noStore });
    }
    return Response.json(lemma, { headers: noStore });
  } catch {
    return Response.json({ error: "Unable to load lemma from pequalnp.com." }, { status: 503, headers: noStore });
  }
}
