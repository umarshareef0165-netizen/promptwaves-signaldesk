// SignalDesk — dataset loader.
// The official promptwaves dataset was not in the handbook and had not
// arrived when this build started, so the desk runs on a clearly-labelled
// SYNTHETIC frozen dataset (data/synthetic.json). The moment the real
// dataset arrives, drop it in as data/real.json (same shape) and set
// DATASET=real — the pipeline, agents and UI do not change.

import type { MarketDataset } from "./types";
import synthetic from "../data/synthetic.json";

export function loadDataset(extraFeed?: unknown[]): MarketDataset {
  const which = (process.env.DATASET ?? "synthetic").toLowerCase();
  let base: MarketDataset = synthetic as unknown as MarketDataset;
  if (which === "real") {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      base = require("../data/real.json") as MarketDataset;
    } catch {
      base = synthetic as unknown as MarketDataset;
    }
  }
  if (extraFeed && Array.isArray(extraFeed) && extraFeed.length > 0) {
    // Extra feed items (e.g. a judge's Market Shock item) are appended
    // as-is, marked unverified unless the caller says otherwise.
    const items = extraFeed as MarketDataset["feed"];
    return { ...base, feed: [...base.feed, ...items] };
  }
  return base;
}

export function datasetLabel(ds: MarketDataset): string {
  return ds.synthetic
    ? `${ds.name} — SYNTHETIC (official dataset pending)`
    : `${ds.name} — official dataset`;
}
