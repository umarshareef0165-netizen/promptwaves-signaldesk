// SignalDesk — tools. Real functions over the market dataset; agents
// reason only over what these tools return. Nothing is invented: prices
// come from the dataset, claims come from filings/feed passages.

import type { Company, FeedItem, Filing, MarketDataset } from "./types";

export interface ToolContext {
  dataset: MarketDataset;
  company: Company;
}

export function contextFor(dataset: MarketDataset, code: string): ToolContext {
  const company = dataset.companies.find((c) => c.code === code);
  if (!company) throw new Error(`Unknown company code: ${code}`);
  return { dataset, company };
}

export function priceStats(ctx: ToolContext) {
  const closes = ctx.company.prices.map((p) => p.close);
  const first = closes[0];
  const last = closes[closes.length - 1];
  const changePct = ((last - first) / first) * 100;
  const rets: number[] = [];
  for (let i = 1; i < closes.length; i++) rets.push((closes[i] - closes[i - 1]) / closes[i - 1]);
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const variance = rets.reduce((a, b) => a + (b - mean) ** 2, 0) / rets.length;
  const volPct = Math.sqrt(variance) * 100;
  const idx = ctx.company.indexCloses;
  const idxChange = ((idx[idx.length - 1].close - idx[0].close) / idx[0].close) * 100;
  return {
    first,
    last,
    changePct: round1(changePct),
    volPct: round1(volPct),
    indexChangePct: round1(idxChange),
    excessPct: round1(changePct - idxChange),
    weeks: closes.length,
  };
}

export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function filingsFor(ctx: ToolContext): Filing[] {
  return ctx.dataset.filings.filter((f) => f.company === ctx.company.code);
}

export function feedFor(ctx: ToolContext): FeedItem[] {
  return ctx.dataset.feed.filter(
    (f) => f.company === null || f.company === ctx.company.code,
  );
}

export function feedById(dataset: MarketDataset, id: string): FeedItem | undefined {
  return dataset.feed.find((f) => f.id === id);
}

/** Sentiment counts over feed items that mention the company. */
export function feedMix(ctx: ToolContext) {
  const items = feedFor(ctx).filter((f) => f.company === ctx.company.code);
  const byKind: Record<string, number> = {};
  const byTier: Record<string, number> = {};
  for (const it of items) {
    byKind[it.kind] = (byKind[it.kind] ?? 0) + 1;
    byTier[it.tier] = (byTier[it.tier] ?? 0) + 1;
  }
  return { total: items.length, byKind, byTier };
}
