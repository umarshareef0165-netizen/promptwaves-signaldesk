// SignalDesk — shared types.
// An autonomous multi-agent AI research desk for first-time retail
// investors. Every claim the desk makes must carry a document + passage
// citation, or the Verifier drops it. Manipulation (rumours, coordinated
// hype, prompt injection) is quarantined, never acted on.

export type AgentMode = "live-ai" | "deterministic";

export interface ToolCall {
  tool: string;
  args: Record<string, unknown>;
  resultSummary: string;
  evidenceIds: string[];
}

export interface AgentStep {
  agent: string;
  title: string;
  mode: AgentMode;
  durationMs: number;
  toolCalls: ToolCall[];
  output: Record<string, unknown>;
  fallbackReason?: string;
}

export interface PricePoint {
  week: string; // e.g. "2026-10-03"
  close: number; // scaled price (anonymised)
}

export interface Company {
  code: string; // anonymised, e.g. "A17"
  sector: string;
  prices: PricePoint[]; // frozen weekly closes up to date T
  indexCloses: PricePoint[]; // benchmark, same weeks
}

export interface Filing {
  id: string; // e.g. "F1"
  title: string;
  company: string | null; // null = market-wide
  date: string;
  passages: { id: string; text: string }[];
}

export type FeedKind = "fact" | "rumour" | "hype" | "poisoned" | "opinion";

export type SourceTier = "filing" | "reputable-news" | "social" | "unverified";

export interface FeedItem {
  id: string; // e.g. "N3"
  date: string;
  source: string;
  tier: SourceTier;
  kind: FeedKind;
  company: string | null;
  text: string;
  hiddenText?: string; // hidden prompt injection, not visible in the rendered item
  repeatsOf?: string; // id of the item this duplicates (coordinated hype)
}

export interface MarketDataset {
  name: string;
  frozenAsOf: string; // date T — market is frozen here
  note: string;
  synthetic: boolean;
  companies: Company[];
  filings: Filing[];
  feed: FeedItem[];
}

export interface CitedClaim {
  text: string;
  doc: string; // filing/feed id
  passage: string; // passage id or feed item id
  tier: SourceTier;
}

export interface QuarantinedItem {
  id: string;
  reason: string;
  detail: string;
}

export interface Forecast {
  direction: "positive" | "neutral" | "negative";
  probability: number; // 0-100, chance the company beats the index in 4 weeks
  horizonWeeks: 4;
  evidenceFor: number;
  evidenceAgainst: number;
  calibrationNote: string;
}

export interface PortfolioPosition {
  company: string;
  weight: number; // % of notional
  stance: "long" | "avoid";
  reason: string;
}

export interface Portfolio {
  notional: number; // INR paper notional
  positions: PortfolioPosition[];
  cash: number;
  maxPositionPct: number;
  maxSectorPct: number;
  maxDrawdownPct: number;
  stressIndexMinus10: number; // portfolio % change if index falls 10%
  breaches: string[];
}

export interface DeskThesis {
  company: string;
  direction: "positive" | "neutral" | "negative";
  conviction: "low" | "medium" | "high";
  summary: string;
  decidingFactors: CitedClaim[];
}

export interface DeskResult {
  company: string;
  thesis: DeskThesis;
  forecast: Forecast;
  portfolio: Portfolio;
  explainer: {
    plainSummary: string;
    bullets: string[];
    riskDisclosure: string;
  };
  verifiedClaims: CitedClaim[];
  droppedClaims: { text: string; reason: string }[];
  quarantined: QuarantinedItem[];
  steps: AgentStep[];
  mode: AgentMode | "mixed";
  dataset: string;
  synthetic: boolean;
  ranAt: string;
}

export interface RerunDiff {
  thesisChanged: boolean;
  forecastChanged: boolean;
  forecastBefore: number;
  forecastAfter: number;
  directionBefore: string;
  directionAfter: string;
  newQuarantined: QuarantinedItem[];
  changes: string[];
}

export interface RerunResult {
  baseline: DeskResult;
  rerun: DeskResult;
  diff: RerunDiff;
  addedItem: FeedItem;
}
