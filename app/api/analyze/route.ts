// SignalDesk — POST /api/analyze
// Body: { company?: string, simulateOutage?: boolean }
// Runs the full 8-agent desk on one company and returns the DeskResult:
// thesis + forecast + paper portfolio + explainer + citations + quarantined.
import { NextResponse } from "next/server";
import { runDesk } from "@/lib/orchestrator";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      company?: string;
      simulateOutage?: boolean;
    };
    const code = typeof body.company === "string" && body.company ? body.company.toUpperCase() : "A17";
    const result = await runDesk(code, { simulateOutage: Boolean(body.simulateOutage) });
    return NextResponse.json(result);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
