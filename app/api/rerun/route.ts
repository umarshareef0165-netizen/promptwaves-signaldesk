// SignalDesk — POST /api/rerun (Market Shock)
// Body: { company?: string, itemText: string, source?: string, simulateOutage?: boolean }
// The judge pastes a new feed item; the full desk re-runs with it and the
// response shows the updated thesis plus exactly what changed and why.
// A poisoned / rumour / hype item is quarantined and changes nothing.
import { NextResponse } from "next/server";
import { runRerun } from "@/lib/orchestrator";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      company?: string;
      itemText?: string;
      source?: string;
      simulateOutage?: boolean;
    };
    if (typeof body.itemText !== "string" || body.itemText.trim().length < 10) {
      return NextResponse.json({ error: "itemText is required (at least 10 characters)." }, { status: 400 });
    }
    const code = typeof body.company === "string" && body.company ? body.company.toUpperCase() : "A17";
    const result = await runRerun(code, body.itemText.trim(), body.source ?? "Pasted by judge", {
      simulateOutage: Boolean(body.simulateOutage),
    });
    return NextResponse.json(result);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
