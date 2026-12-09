// SignalDesk — GET /api/companies
// Lists the anonymised companies in the frozen dataset, plus the dataset
// label (synthetic vs official) and the freeze date.
import { NextResponse } from "next/server";
import { datasetLabel, loadDataset } from "@/lib/dataset";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const ds = loadDataset();
  return NextResponse.json({
    dataset: ds.name,
    label: datasetLabel(ds),
    synthetic: ds.synthetic,
    frozenAsOf: ds.frozenAsOf,
    companies: ds.companies.map((c) => ({ code: c.code, sector: c.sector })),
  });
}
